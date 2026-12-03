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

  /** Un compte suspendu (section 11) perd l'accès tout de suite, même avec un jeton encore valable. */
  protected async validate({ sub }: JwtClaims) {
    const vendeur = sub ? await this.vendeurs.trouverParId(sub) : null;
    return vendeur && !vendeur.suspendu ? vendeur : null;
  }
}
