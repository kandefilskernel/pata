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
import type { Vendeur } from '../db/schema.js';
import { profilDto } from '../vendeurs/vendeurs.dto.js';
import { VendeursRepository } from '../vendeurs/vendeurs.repository.js';
import { estSuspendu, suspensionEchue } from '../vendeurs/suspension.js';
import { CodesService } from './codes.service.js';
import { PIN_REGEX, PinService } from './pin.service.js';
import { normaliserTelephone } from './telephone.js';

const demanderCodeSchema = z.object({ telephone: z.string().max(30) });
const verifierCodeSchema = z.object({
  telephone: z.string().max(30),
  code: z.string().regex(/^\d{6}$/),
  // Obligatoire tant que le compte n'a pas de PIN ; sinon, un nouveau PIN remplace l'ancien (PIN oublié).
  pin: z.string().regex(PIN_REGEX).optional(),
});
const connexionSchema = z.object({ telephone: z.string().max(30), pin: z.string().regex(PIN_REGEX) });

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly codes: CodesService,
    private readonly vendeurs: VendeursRepository,
    private readonly tokens: TokenService,
    private readonly pins: PinService,
  ) {}

  /** Dit si ce numéro a déjà un PIN : l'application sait alors s'il faut demander le PIN ou envoyer un SMS. */
  @Post('statut')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 15 * 60_000 } })
  async statut(@Body({ schema: demanderCodeSchema }) body: z.infer<typeof demanderCodeSchema>) {
    const vendeur = await this.vendeurs.trouverParTelephone(this.telephone(body.telephone));
    return { aPin: Boolean(vendeur?.pinHash) };
  }

  /** Connexion de tous les jours : numéro + PIN, sans SMS. */
  @Post('connexion')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 15 * 60_000 } })
  async connexion(@Body({ schema: connexionSchema }) body: z.infer<typeof connexionSchema>) {
    const vendeur = await this.pins.verifier(await this.vendeurs.trouverParTelephone(this.telephone(body.telephone)), body.pin);
    return this.ouvrirSession(vendeur);
  }

  /** Étape 1 : envoyer le code SMS (qui certifie le numéro). Dit si le compte a déjà un PIN. */
  @Post('code')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  async demanderCode(@Body({ schema: demanderCodeSchema }) body: z.infer<typeof demanderCodeSchema>) {
    const telephone = this.telephone(body.telephone);
    await this.codes.envoyer(telephone);
    return { envoye: true, aPin: Boolean((await this.vendeurs.trouverParTelephone(telephone))?.pinHash) };
  }

  /** Étape 2 : vérifier le code, créer le compte au besoin, et donner le jeton de connexion. */
  @Post('verifier')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 15 * 60_000 } })
  async verifier(@Body({ schema: verifierCodeSchema }) body: z.infer<typeof verifierCodeSchema>) {
    const telephone = this.telephone(body.telephone);
    // Avant de consommer le code : sans PIN à créer, la personne pourrait se retrouver sans moyen de se reconnecter.
    if (!body.pin && !(await this.vendeurs.trouverParTelephone(telephone))?.pinHash) {
      throw new BadRequestException('Créez votre code PIN');
    }
    if (!(await this.codes.verifier(telephone, body.code))) {
      throw new UnauthorizedException('Code incorrect ou expiré');
    }
    let vendeur = await this.vendeurs.trouverOuCreer(telephone);
    if (body.pin) {
      await this.pins.definir(vendeur.id, body.pin);
      vendeur = { ...vendeur, pinHash: 'defini', pinEssais: 0, pinBloqueJusqua: null };
    }
    return this.ouvrirSession(vendeur);
  }

  private async ouvrirSession(vendeur: Vendeur) {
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
