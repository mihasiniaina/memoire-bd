#!/bin/sh
# Configure le serveur d'envoi des e-mails du realm (invitations, mot de passe
# oublié) sans toucher au reste du realm. Par défaut : Gmail (smtp.gmail.com:587,
# STARTTLS).
#
# Gmail exige un « mot de passe d'application » (16 caractères), pas le mot de
# passe du compte : https://myaccount.google.com/apppasswords (validation en deux
# étapes activée). L'expéditeur doit être l'adresse du compte, sinon Gmail la
# remplace.
#
# Les secrets ne sont jamais passés en clair sur la ligne de commande : ils sont
# lus dans les variables d'environnement du conteneur.
#
# Exemple (depuis l'hôte, les valeurs venant de .devcontainer/.env) :
#   docker cp scripts/keycloak-smtp.sh memoire-bd_devcontainer-keycloak-1:/tmp/
#   docker exec --env-file .devcontainer/.env memoire-bd_devcontainer-keycloak-1 \
#     sh /tmp/keycloak-smtp.sh
set -eu

KC=/opt/keycloak/bin/kcadm.sh
SERVER=${KEYCLOAK_URL:-http://localhost:8080}
REALM=${KEYCLOAK_REALM:-cem}

: "${KC_BOOTSTRAP_ADMIN_USERNAME:?KC_BOOTSTRAP_ADMIN_USERNAME est requis}"
: "${KC_BOOTSTRAP_ADMIN_PASSWORD:?KC_BOOTSTRAP_ADMIN_PASSWORD est requis}"
: "${SMTP_USER:?SMTP_USER est requis (adresse Gmail de l’expéditeur)}"
: "${SMTP_PASSWORD:?SMTP_PASSWORD est requis (mot de passe d’application Gmail)}"

SMTP_HOST=${SMTP_HOST:-smtp.gmail.com}
SMTP_PORT=${SMTP_PORT:-587}
SMTP_FROM=${SMTP_FROM:-$SMTP_USER}
# Un mot de passe d'application Gmail s'affiche par groupes de 4 : espaces retirés.
SMTP_PASSWORD=$(printf '%s' "$SMTP_PASSWORD" | tr -d ' ')

$KC config credentials --server "$SERVER" --realm master \
  --user "$KC_BOOTSTRAP_ADMIN_USERNAME" \
  --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null

$KC update "realms/$REALM" \
  -s "smtpServer.host=$SMTP_HOST" \
  -s "smtpServer.port=$SMTP_PORT" \
  -s "smtpServer.from=$SMTP_FROM" \
  -s "smtpServer.fromDisplayName=Caisse d'Épargne - Frais médicaux" \
  -s smtpServer.auth=true \
  -s "smtpServer.user=$SMTP_USER" \
  -s "smtpServer.password=$SMTP_PASSWORD" \
  -s smtpServer.starttls=true \
  -s smtpServer.ssl=false \
  -s smtpServer.connectionTimeout=5000 \
  -s smtpServer.timeout=10000 \
  -s smtpServer.writeTimeout=10000

echo "Serveur d'envoi du realm $REALM : $SMTP_HOST:$SMTP_PORT, expéditeur $SMTP_FROM."
