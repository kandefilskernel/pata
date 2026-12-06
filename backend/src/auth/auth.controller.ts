import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { profilDto } from '../vendeurs/vendeurs.dto.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';
import { estSuspendu, suspensionEchue } from '../vendeurs/suspension.js';
import { CodesService } from './codes.service.js';
import { normaliserTelephone } from './telephone.js';

const demanderCodeSchema = z.object({ telephone: z.string().max(30) });
const verifierCodeSchema = z.object({ telephone: z.string().max(30), code: z.string().regex(/^\d{6}$/) });

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly codes: CodesService,
    private readonly vendeurs: VendeursRepository,
    private readonly tokens: TokenService,
  ) {}

  /** Étape 1 de l'inscription : envoyer le code SMS. */
  @Post('code')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  async demanderCode(@Body({ schema: demanderCodeSchema }) body: z.infer<typeof demanderCodeSchema>) {
    await this.codes.envoyer(this.telephone(body.telephone));
    return { envoye: true };
  }

  /** Étape 2 : vérifier le code, créer le compte au besoin, et donner le jeton de connexion. */
  @Post('verifier')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 15 * 60_000 } })
  async verifier(@Body({ schema: verifierCodeSchema }) body: z.infer<typeof verifierCodeSchema>) {
    const telephone = this.telephone(body.telephone);
    if (!(await this.codes.verifier(telephone, body.code))) {
      throw new UnauthorizedException('Code incorrect ou expiré');
    }
    const vendeur = await this.vendeurs.trouverOuCreer(telephone);
    if (estSuspendu(vendeur)) {
      const jusqua = vendeur.suspenduJusquA
        ? ` jusqu’au ${vendeur.suspenduJusquA.toLocaleDateString('fr-FR', { timeZone: 'Africa/Lubumbashi' })}`
        : '';
      throw new ForbiddenException(`Compte suspendu${jusqua}. Contactez l’équipe Pata Leo.`);
    }
    if (suspensionEchue(vendeur)) await this.vendeurs.leverSuspension(vendeur.id);
    const { accessToken, expiresIn } = await this.tokens.issue(vendeur.id);
    return { accessToken, expiresIn, vendeur: profilDto(vendeur) };
  }

  private telephone(saisie: string): string {
    const telephone = normaliserTelephone(saisie);
    if (!telephone) throw new BadRequestException('Numéro de téléphone congolais invalide');
    return telephone;
  }
}
