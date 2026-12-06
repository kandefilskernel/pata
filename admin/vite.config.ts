import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// En développement, les appels au serveur Pata (port 3100) passent par Vite : pas de CORS à régler.
// En production, VITE_API_URL donne l'adresse du serveur, qui doit autoriser cette origine (CORS_ORIGINS).
const serveur = 'http://127.0.0.1:3100'; // le serveur écoute en IPv4 (0.0.0.0)

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/admin': serveur, '/auth': serveur, '/categories': serveur, '/fichiers': serveur },
  },
});
