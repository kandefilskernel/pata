import type { Vendeur } from '../db/schema.js';

// L'utilisateur connecté est un vendeur, rechargé depuis la base à chaque requête.
declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: Vendeur;
    refreshTokens: false;
  }
}

export {};
