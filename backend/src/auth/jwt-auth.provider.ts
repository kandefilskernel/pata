import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import type { Vendeur } from '../db/schema.js';
import { estSuspendu, suspensionEchue } from '../vendeurs/suspension.js';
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
   * Un compte suspendu (section 11) perd l'accès tout de suite, même avec un jeton encore valable ;
   * une suspension temporaire finie est levée à la première requête.
   */
  protected async validate({ sub }: JwtClaims) {
    const vendeur = sub ? await this.vendeurs.trouverParId(sub) : null;
    if (!vendeur || estSuspendu(vendeur)) return null;
    if (suspensionEchue(vendeur)) {
      await this.vendeurs.leverSuspension(vendeur.id);
      return { ...vendeur, suspendu: false, suspenduJusquA: null, motifSuspension: null };
    }
    return vendeur;
  }
}
