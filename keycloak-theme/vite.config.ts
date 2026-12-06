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
            accountThemeImplementation: "none"
        })
    ]
});
