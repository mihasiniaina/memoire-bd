#!/usr/bin/env node
/**
 * Lance `keycloakify build`. Keycloakify appelle `mvn` pour empaqueter le jar :
 * si Maven n'est pas installé, on place en tête du PATH un `mvn` qui exécute
 * Maven dans Docker (cache des dépendances dans le volume keycloak-theme-m2).
 *
 * Le jar est monté dans le conteneur Keycloak (docker-compose) : sous Windows,
 * le fichier est verrouillé tant que Keycloak tourne. On arrête donc les
 * conteneurs qui montent /opt/keycloak/providers, puis on les relance.
 */
import { execSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const IMAGE = "maven:3.9-eclipse-temurin-17";
const CACHE = "keycloak-theme-m2";

function aMaven() {
    try {
        execSync("mvn --version", { stdio: "ignore" });
        return true;
    } catch {
        return false;
    }
}

const env = { ...process.env };

if (!aMaven()) {
    try {
        execSync("docker info", { stdio: "ignore" });
    } catch {
        console.error("Ni Maven ni Docker ne sont disponibles : installez l'un des deux.");
        process.exit(1);
    }
    console.log(`Maven absent : utilisation de l'image Docker ${IMAGE}.`);
    const dossier = mkdtempSync(join(tmpdir(), "mvn-docker-"));
    const run = `docker run --rm -v "%CD%":/w -v ${CACHE}:/root/.m2 -w /w ${IMAGE} mvn`;
    if (process.platform === "win32") {
        writeFileSync(join(dossier, "mvn.cmd"), `@${run} %*\r\n`);
    } else {
        const fichier = join(dossier, "mvn");
        writeFileSync(
            fichier,
            `#!/bin/sh\nexec ${run.replace('"%CD%"', '"$PWD"')} "$@"\n`
        );
        chmodSync(fichier, 0o755);
    }
    const cle = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
    env[cle] = `${dossier}${delimiter}${env[cle] ?? ""}`;
}

function conteneursKeycloak() {
    try {
        return execSync('docker ps -q --filter "volume=/opt/keycloak/providers"', {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"]
        })
            .split(/\s+/)
            .filter(Boolean);
    } catch {
        return [];
    }
}

const conteneurs = conteneursKeycloak();
if (conteneurs.length > 0) {
    console.log("Arrêt de Keycloak le temps du build…");
    execSync(`docker stop ${conteneurs.join(" ")}`, { stdio: "ignore" });
}

const resultat = spawnSync("npx", ["keycloakify", "build"], {
    stdio: "inherit",
    env,
    shell: true
});
if (conteneurs.length > 0) {
    execSync(`docker start ${conteneurs.join(" ")}`, { stdio: "ignore" });
    console.log("Keycloak redémarré avec le nouveau thème.");
}
process.exit(resultat.status ?? 1);
