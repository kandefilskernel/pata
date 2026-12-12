import { Body, Controller, Get, HttpCode, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Vendeur } from '../db/schema.js';
import { FichiersService, TAILLE_MAX_PHOTO } from '../fichiers/fichiers.service.js';
import { ReputationService } from '../reputation/reputation.service.js';
import {
  collegueDto,
  jetonPushSchema,
  modifierProfilSchema,
  profilDto,
  servicesSchema,
  type JetonPush,
  type ModifierProfil,
  type Services,
} from './vendeurs.dto.js';
import { JOURS_ACTIF, VendeursRepository } from './vendeurs.repository.js';

@Controller()
export class VendeursController {
  constructor(
    private readonly vendeurs: VendeursRepository,
    private readonly fichiers: FichiersService,
    private readonly reputation: ReputationService,
  ) {}

  @Get('moi')
  moi(@CurrentUser() moi: Vendeur) {
    return profilDto(moi);
  }

  /** Inscription (fin) et écran « Profil et paramètres » ; aussi l'interrupteur du réseau. */
  @Patch('moi')
  async modifier(@CurrentUser() moi: Vendeur, @Body({ schema: modifierProfilSchema }) body: ModifierProfil) {
    return profilDto(await this.vendeurs.mettreAJour(moi.id, body));
  }

  @Post('moi/photo-etal')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: TAILLE_MAX_PHOTO, files: 1 } }))
  async photoEtal(@CurrentUser() moi: Vendeur, @UploadedFile() photo: Express.Multer.File) {
    const chemin = await this.fichiers.enregistrerPhoto(photo);
    return profilDto(await this.vendeurs.mettreAJour(moi.id, { photoEtal: chemin }));
  }

  @Put('moi/jeton-push')
  @HttpCode(204)
  async jetonPush(@CurrentUser() moi: Vendeur, @Body({ schema: jetonPushSchema }) body: JetonPush) {
    await this.vendeurs.mettreAJour(moi.id, { jetonPush: body.jeton });
  }

  /** Annuaire de « Mon réseau » : commissionnaires, vendeurs de terrains, transporteurs, artisans de ma ville. */
  @Get('services')
  async services(@CurrentUser() moi: Vendeur, @Query({ schema: servicesSchema }) query: Services) {
    const ville = await this.vendeurs.villeDe(moi);
    if (!ville) return [];
    const personnes = await this.vendeurs.services(moi, query.metier, ville);
    const reputations = await this.reputation.de(personnes.map((p) => p.id));
    return personnes
      .map((p) => collegueDto(p, reputations.get(p.id)))
      .sort((a, b) => Number(b.vendeurFiable) - Number(a.vendeurFiable)); // à égalité, l'ordre par quartier est gardé
  }

  @Get('vendeurs/proches')
  async proches(@CurrentUser() moi: Vendeur) {
    if (!moi.reseauActif) return []; // réciprocité : il faut partager pour voir
    const proches = await this.vendeurs.proches(moi);
    const ids = proches.map((v) => v.id);
    const [reputations, activites, depannages] = await Promise.all([
      this.reputation.de(ids),
      this.vendeurs.derniereActivite(ids),
      this.reputation.depannagesDonnes(ids),
    ]);
    const limite = Date.now() - JOURS_ACTIF * 24 * 3600 * 1000;
    return proches
      .map((v) => ({
        ...collegueDto(v, reputations.get(v.id)),
        actif: (activites.get(v.id)?.getTime() ?? 0) >= limite,
        depannagesDonnes: depannages.get(v.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          Number(b.vendeurFiable) - Number(a.vendeurFiable) ||
          Number(b.actif) - Number(a.actif) ||
          b.depannagesDonnes - a.depannagesDonnes ||
          Number(b.ouvert) - Number(a.ouvert),
      ); // à égalité, l'ordre par emplacement du serveur est gardé (tri stable)
  }
}
