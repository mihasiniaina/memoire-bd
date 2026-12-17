import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { keycloakify } from "keycloakify/vite-plugin";

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        keycloakify({
            themeName: "cem",
            themeVersion: "1.0.0",
            artifactId: "keycloak-theme-cem",
            groupId: "mg.cem.frais-medicaux",
            accountThemeImplementation: "none",
            // Keycloak 26 uniquement : un seul jar, monté tel quel dans
            // /opt/keycloak/providers par .devcontainer/docker-compose.yml.
            keycloakVersionTargets: {
                "22-to-25": false,
                "all-other-versions": "keycloak-theme-cem.jar"
            }
        })
    ]
});
