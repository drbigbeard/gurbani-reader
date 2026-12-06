import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { existsSync, readFileSync } from 'node:fs';
// The owner's own Dasam translations are private. They are read from a file that git ignores
// (dasam-owner-translations.private.json) and built in only when VITE_OWNER_BUILD=true, so
// they can never reach the public repository or a public release by accident.
var ownerFile = new URL('./data/owner-layer/dasam-owner-translations.private.json', import.meta.url);
var ownerDasam = process.env.VITE_OWNER_BUILD === 'true' && existsSync(ownerFile)
    ? JSON.parse(readFileSync(ownerFile, 'utf8')).banis
    : null;
export default defineConfig({
    define: { __OWNER_DASAM__: JSON.stringify(ownerDasam) },
    plugins: [
        react(),
        VitePWA({
            disable: process.env.NATIVE_BUILD === 'true',
            registerType: 'autoUpdate',
            includeAssets: ['icon.svg'],
            manifest: {
                name: 'Shabad Sojhi',
                short_name: 'Sojhi',
                description: 'Read, find and understand Gurbani',
                theme_color: '#f5f0e5',
                background_color: '#f5f0e5',
                display: 'standalone',
                start_url: '/',
                icons: [
                    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }
                ]
            },
            workbox: {
                navigateFallback: '/index.html',
                globPatterns: ['**/*.{js,css,html,svg,webmanifest}'],
                cleanupOutdatedCaches: true
            }
        })
    ],
    build: {
        // Source maps are for the web preview only; never ship them inside the mobile app.
        sourcemap: process.env.NATIVE_BUILD !== 'true'
    }
});
