#!/bin/sh
# Configure le realm Keycloak du BFF Frais Médicaux CEM.
#
# Prérequis :
#   - le thème `cem` est déployé dans /opt/keycloak/providers ;
#   - les variables KC_BOOTSTRAP_ADMIN_USERNAME et
#     KC_BOOTSTRAP_ADMIN_PASSWORD sont disponibles dans le conteneur ;
#   - BFF_SECRET et ADMIN_SECRET sont fournis à l'exécution.
#
# Exemple :
#   docker exec \
#     -e BFF_SECRET="$KEYCLOAK_BFF_CLIENT_SECRET" \
#     -e ADMIN_SECRET="$KEYCLOAK_ADMIN_CLIENT_SECRET" \
#     keycloak-dev sh /tmp/keycloak-setup.sh
set -eu

: "${BFF_SECRET:?BFF_SECRET est requis}"
: "${ADMIN_SECRET:?ADMIN_SECRET est requis}"

KC=/opt/keycloak/bin/kcadm.sh
SERVER=${KEYCLOAK_URL:-http://localhost:8080}
REALM=${KEYCLOAK_REALM:-cem}
BFF_CLIENT=${KEYCLOAK_BFF_CLIENT_ID:-frais-medicaux-cem-bff}
ADMIN_CLIENT=${KEYCLOAK_ADMIN_CLIENT_ID:-frais-medicaux-cem-admin}
APP_BASE_URL=${APP_BASE_URL:-http://localhost:3000}
FRONTEND_BASE_URL=${FRONTEND_BASE_URL:-http://localhost:5173}
# Serveur d'envoi des e-mails (invitations, mot de passe oublié). Pour Gmail,
# voir scripts/keycloak-smtp.sh, qui ne met à jour que cette partie du realm.
SMTP_HOST=${SMTP_HOST:-mailpit}
SMTP_PORT=${SMTP_PORT:-1025}
SMTP_FROM=${SMTP_FROM:-no-reply@cem.local}
SMTP_USER=${SMTP_USER:-}
SMTP_PASSWORD=${SMTP_PASSWORD:-}
SMTP_STARTTLS=${SMTP_STARTTLS:-false}
SMTP_AUTH=false
[ -n "$SMTP_USER" ] && SMTP_AUTH=true

$KC config credentials --server "$SERVER" --realm master \
  --user "$KC_BOOTSTRAP_ADMIN_USERNAME" \
  --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null

if ! $KC get "realms/$REALM" >/dev/null 2>&1; then
  $KC create realms -s realm="$REALM" -s enabled=true \
    -s registrationAllowed=false \
    -s registrationEmailAsUsername=true \
    -s loginWithEmailAllowed=true \
    -s duplicateEmailsAllowed=false \
    -s resetPasswordAllowed=true \
    -s editUsernameAllowed=false \
    -s verifyEmail=true >/dev/null
fi

$KC update "realms/$REALM" \
  -s accessTokenLifespan=1800 \
  -s ssoSessionIdleTimeout=1800 \
  -s ssoSessionMaxLifespan=1296000 \
  -s revokeRefreshToken=true \
  -s refreshTokenMaxReuse=0 \
  -s accessCodeLifespanLogin=3600 \
  -s actionTokenGeneratedByUserLifespan=900 \
  -s bruteForceProtected=true \
  -s failureFactor=5 \
  -s waitIncrementSeconds=60 \
  -s maxFailureWaitSeconds=900 \
  -s smtpServer.host="$SMTP_HOST" \
  -s smtpServer.port="$SMTP_PORT" \
  -s "smtpServer.from=$SMTP_FROM" \
  -s "smtpServer.fromDisplayName=Caisse d'Épargne - Frais médicaux" \
  -s smtpServer.auth=$SMTP_AUTH \
  -s "smtpServer.user=$SMTP_USER" \
  -s "smtpServer.password=$SMTP_PASSWORD" \
  -s smtpServer.starttls=$SMTP_STARTTLS \
  -s smtpServer.ssl=false \
  -s smtpServer.connectionTimeout=5000 \
  -s smtpServer.timeout=10000 \
  -s loginTheme=cem \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["fr"]' \
  -s defaultLocale=fr \
  -s "displayName=Caisse d'Épargne - Frais médicaux" >/dev/null

# Adresse e-mail = compte Gmail uniquement (même motif que le BFF,
# src/common/utils/gmail.ts, et que le thème). Keycloak le vérifie à chaque
# création ou modification d'un compte (console admin, API, profil).
# La sortie de kcadm est indentée de façon stable : on insère le validateur
# `pattern` dans le bloc `validations` de l'attribut email, une seule fois.
UP_FILE=/tmp/user-profile.json
$KC get "realms/$REALM/users/profile" > "$UP_FILE"
if ! grep -q 'gmail' "$UP_FILE"; then
  sed -i '/"name" : "email"/,/"validations" : {/ s|"validations" : {|"validations" : { "pattern" : { "pattern" : "(?i)^(?!\\\\.)(?!.*\\\\.\\\\.)[a-z0-9.]{5,29}[a-z0-9](\\\\+[a-z0-9._-]+)?@gmail\\\\.com$", "error-message" : "invalidEmailMessage" },|' "$UP_FILE"
  grep -q 'gmail' "$UP_FILE" || { echo "Règle Gmail : bloc email introuvable." >&2; exit 1; }
  $KC update "realms/$REALM/users/profile" -f "$UP_FILE" >/dev/null
fi
rm -f "$UP_FILE"

BFF_ID=$($KC get clients -r "$REALM" -q clientId="$BFF_CLIENT" --fields id --format csv --noquotes)
if [ -z "$BFF_ID" ]; then
  $KC create clients -r "$REALM" \
    -s clientId="$BFF_CLIENT" \
    -s enabled=true \
    -s clientAuthenticatorType=client-secret \
    -s secret="$BFF_SECRET" \
    -s publicClient=false \
    -s standardFlowEnabled=true \
    -s implicitFlowEnabled=false \
    -s directAccessGrantsEnabled=false \
    -s serviceAccountsEnabled=false \
    -s redirectUris="[\"$APP_BASE_URL/auth/callback\",\"$APP_BASE_URL/auth/registration/complete\"]" \
    -s webOrigins="[\"$FRONTEND_BASE_URL\"]" >/dev/null
  BFF_ID=$($KC get clients -r "$REALM" -q clientId="$BFF_CLIENT" --fields id --format csv --noquotes)
fi

$KC update "clients/$BFF_ID" -r "$REALM" \
  -s enabled=true \
  -s secret="$BFF_SECRET" \
  -s publicClient=false \
  -s standardFlowEnabled=true \
  -s implicitFlowEnabled=false \
  -s directAccessGrantsEnabled=false \
  -s serviceAccountsEnabled=false \
  -s redirectUris="[\"$APP_BASE_URL/auth/callback\",\"$APP_BASE_URL/auth/registration/complete\"]" \
  -s webOrigins="[\"$FRONTEND_BASE_URL\"]" \
  -s "attributes={\"pkce.code.challenge.method\":\"S256\",\"post.logout.redirect.uris\":\"$FRONTEND_BASE_URL\"}" >/dev/null

MAPPERS=$($KC get "clients/$BFF_ID/protocol-mappers/models" -r "$REALM")
if ! printf '%s' "$MAPPERS" | grep -q '"name" : "audience-api"'; then
  $KC create "clients/$BFF_ID/protocol-mappers/models" -r "$REALM" \
    -s name=audience-api \
    -s protocol=openid-connect \
    -s protocolMapper=oidc-audience-mapper \
    -s 'config={"included.custom.audience":"frais-medicaux-cem-api","access.token.claim":"true","id.token.claim":"false"}' >/dev/null
fi

ADMIN_ID=$($KC get clients -r "$REALM" -q clientId="$ADMIN_CLIENT" --fields id --format csv --noquotes)
if [ -z "$ADMIN_ID" ]; then
  $KC create clients -r "$REALM" \
    -s clientId="$ADMIN_CLIENT" \
    -s enabled=true \
    -s clientAuthenticatorType=client-secret \
    -s secret="$ADMIN_SECRET" \
    -s publicClient=false \
    -s standardFlowEnabled=false \
    -s implicitFlowEnabled=false \
    -s directAccessGrantsEnabled=false \
    -s serviceAccountsEnabled=true >/dev/null
  ADMIN_ID=$($KC get clients -r "$REALM" -q clientId="$ADMIN_CLIENT" --fields id --format csv --noquotes)
fi

$KC update "clients/$ADMIN_ID" -r "$REALM" \
  -s enabled=true \
  -s secret="$ADMIN_SECRET" \
  -s publicClient=false \
  -s standardFlowEnabled=false \
  -s implicitFlowEnabled=false \
  -s directAccessGrantsEnabled=false \
  -s serviceAccountsEnabled=true >/dev/null

# Keycloak 26+ expose l'API Admin via le client scope natif kc-admin-api.
# Un simple mapper d'audience ne suffit pas pour appeler l'Admin REST.
SCOPE_ID=$($KC get client-scopes -r "$REALM" --fields id,name --format csv --noquotes \
  | grep ',kc-admin-api$' | cut -d, -f1)
if [ -z "$SCOPE_ID" ]; then
  echo "Client scope kc-admin-api introuvable dans le realm $REALM." >&2
  exit 1
fi
$KC update "clients/$ADMIN_ID/default-client-scopes/$SCOPE_ID" -r "$REALM" -n >/dev/null

SA_ID=$($KC get "clients/$ADMIN_ID/service-account-user" -r "$REALM" --fields id --format csv --noquotes)
RM_ID=$($KC get clients -r "$REALM" -q clientId=realm-management --fields id --format csv --noquotes)
ROLE_JSON=$($KC get "clients/$RM_ID/roles/manage-users" -r "$REALM")
ROLE_ID=$(printf '%s' "$ROLE_JSON" | sed -n 's/.*"id" : "\([^"]*\)".*/\1/p')

if ! $KC get "users/$SA_ID/role-mappings/clients/$RM_ID" -r "$REALM" | grep -q '"name" : "manage-users"'; then
  $KC create "users/$SA_ID/role-mappings/clients/$RM_ID" -r "$REALM" \
    -b "[{\"id\":\"$ROLE_ID\",\"name\":\"manage-users\"}]" >/dev/null
fi

echo "Configuration Keycloak appliquée."
echo "BFF client id: $BFF_ID"
echo "Admin client id: $ADMIN_ID"
echo "Service account id: $SA_ID"
