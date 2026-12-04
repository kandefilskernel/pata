import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import type { Vendeur } from '../db/schema.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';

/** Jeton « Bearer » envoyé par l'application ; le vendeur est rechargé à chaque requête. */
@Injectable()
export class JwtAuth extends JwtBearerProvider<Vendeur> {
  constructor(
    private readonly vendeurs: VendeursRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  /**
   * Un compte suspendu (section 11) perd l'accès tout de suite, même avec un jeton encore valable.
   * De même, un jeton dont la version ne correspond plus à celle du compte est refusé : c'est ainsi
   * que « déconnecter tous les appareils » coupe les anciens jetons (téléphone perdu ou volé).
   * Un jeton émis avant l'ajout de la version compte comme version 1 : les vendeuses déjà
   * connectées ne sont pas déconnectées au déploiement (un nouveau code SMS coûte).
   */
  protected async validate({ sub, ver }: JwtClaims) {
    const vendeur = sub ? await this.vendeurs.trouverParId(sub) : null;
    if (!vendeur || vendeur.suspendu) return null;
    return (ver ?? 1) === vendeur.jetonVersion ? vendeur : null;
  }
}
