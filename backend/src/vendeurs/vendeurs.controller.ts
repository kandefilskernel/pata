import { Body, Controller, Get, HttpCode, Patch, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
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
  type JetonPush,
  type ModifierProfil,
} from './vendeurs.dto.js';
import { VendeursRepository } from './vendeurs.repository.js';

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

  /**
   * « Déconnecter tous les appareils » (téléphone perdu ou volé) : coupe tous les jetons déjà émis,
   * y compris celui-ci. Il faudra se reconnecter par code SMS.
   */
  @Post('moi/deconnexion-globale')
  @HttpCode(204)
  async deconnexionGlobale(@CurrentUser() moi: Vendeur) {
    await this.vendeurs.revoquerJetons(moi.id);
  }

  @Get('vendeurs/proches')
  async proches(@CurrentUser() moi: Vendeur) {
    if (!moi.reseauActif) return []; // réciprocité : il faut partager pour voir
    const proches = await this.vendeurs.proches(moi);
    const reputations = await this.reputation.de(proches.map((v) => v.id));
    return proches.map((v) => collegueDto(v, reputations.get(v.id)));
  }
}
