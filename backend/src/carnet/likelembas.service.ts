import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import {
  cotisations,
  likelembas,
  membresLikelemba,
  paiementsLikelemba,
  vendeurs,
  type Likelemba,
  type Vendeur,
} from '../db/schema.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';
import { fiabilite } from './fiabilite.js';

/** Lecture des likelembas, partagée par le suivi des cotisations et les paiements. */
@Injectable()
export class LikelembasService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reputation: ReputationService,
  ) {}

  async charger(id: string): Promise<Likelemba> {
    const [likelemba] = await this.db
      .select()
      .from(likelembas)
      .where(eq(likelembas.id, id));
    if (!likelemba) throw new NotFoundException('Likelemba introuvable');
    return likelemba;
  }

  async organisee(id: string, moi: Vendeur): Promise<Likelemba> {
    const likelemba = await this.charger(id);
    if (likelemba.createurId !== moi.id)
      throw new ForbiddenException('Seule l’organisatrice peut faire ça');
    return likelemba;
  }

  /** Les membres (dans l'ordre des tours) ; refuse si je n'en fais pas partie. */
  async membres(id: string, moi: Vendeur) {
    const membres = await this.db
      .select()
      .from(membresLikelemba)
      .where(eq(membresLikelemba.likelembaId, id))
      .orderBy(asc(membresLikelemba.ordre));
    if (!membres.some((m) => m.vendeurId === moi.id))
      throw new NotFoundException('Likelemba introuvable');
    return membres;
  }

  /** Fiabilité de chaque vendeur, toutes likelembas confondues. */
  private async fiabilites(vendeurIds: string[]) {
    const notees = await this.db
      .select({
        vendeurId: cotisations.vendeurId,
        tour: cotisations.tour,
        notee: cotisations.creeLe,
        debut: likelembas.debut,
        frequence: likelembas.frequence,
      })
      .from(cotisations)
      .innerJoin(likelembas, eq(likelembas.id, cotisations.likelembaId))
      .where(inArray(cotisations.vendeurId, vendeurIds));
    const rejetes = await this.db
      .select({ payeurId: paiementsLikelemba.payeurId })
      .from(paiementsLikelemba)
      .where(
        and(
          inArray(paiementsLikelemba.payeurId, vendeurIds),
          eq(paiementsLikelemba.statut, 'rejete'),
        ),
      );
    return new Map(
      vendeurIds.map((id) => [
        id,
        fiabilite(
          notees.filter((n) => n.vendeurId === id),
          rejetes.filter((r) => r.payeurId === id).length,
        ),
      ]),
    );
  }

  /** Chaque likelemba avec ses membres dans l'ordre, le tour en cours, qui a cotisé et les paiements. */
  async details(moi: Vendeur, ids: string[]) {
    if (ids.length === 0) return [];
    const liste = await this.db
      .select()
      .from(likelembas)
      .where(inArray(likelembas.id, ids));
    const membres = await this.db
      .select({ membre: membresLikelemba, vendeur: vendeurs })
      .from(membresLikelemba)
      .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
      .where(inArray(membresLikelemba.likelembaId, ids))
      .orderBy(asc(membresLikelemba.ordre));
    const payes = await this.db
      .select()
      .from(cotisations)
      .where(inArray(cotisations.likelembaId, ids));
    const paiements = await this.db
      .select()
      .from(paiementsLikelemba)
      .where(inArray(paiementsLikelemba.likelembaId, ids))
      .orderBy(desc(paiementsLikelemba.creeLe));
    const vendeurIds = [...new Set(membres.map((m) => m.vendeur.id))];
    const reputations = await this.reputation.de(vendeurIds);
    const fiables = await this.fiabilites(vendeurIds);
    const aujourdhui = jourLocal();

    return liste
      .map((l) => {
        const siens = membres.filter((m) => m.membre.likelembaId === l.id);
        const pos = position(l.debut, l.frequence, siens.length, aujourdhui);
        const tourAffiche = Math.max(pos.tour, 1);
        const aCotise = (vendeurId: string, tour: number) =>
          payes.some(
            (p) =>
              p.likelembaId === l.id &&
              p.vendeurId === vendeurId &&
              p.tour === tour,
          );
        const beneficiaire = siens.find((m) => m.membre.ordre === tourAffiche);
        const moiMembre = siens.find((m) => m.vendeur.id === moi.id);
        const leurs = paiements.filter((p) => p.likelembaId === l.id);
        return {
          id: l.id,
          nom: l.nom,
          montant: l.montant,
          devise: l.devise,
          frequence: l.frequence,
          debut: l.debut,
          regles: l.regles,
          // Tant que quelqu'un n'a pas accepté les règles, il ne peut pas déclarer de paiement.
          reglesAcceptees: siens.filter((m) => m.membre.reglesAccepteesLe)
            .length,
          jeSuisOrganisatrice: l.createurId === moi.id,
          organisatriceId: l.createurId,
          organisatrice:
            siens.find((m) => m.vendeur.id === l.createurId)?.vendeur.nom ??
            null,
          // Ce que reçoit le bénéficiaire à chaque tour : la cotisation de chaque membre.
          cagnotte: l.montant * siens.length,
          tour: pos.tour,
          terminee: pos.terminee,
          jourTour: pos.jourTour,
          jourSuivant: pos.jourSuivant,
          beneficiaire: beneficiaire
            ? collegueDto(
                beneficiaire.vendeur,
                reputations.get(beneficiaire.vendeur.id),
              )
            : null,
          cotisesCeTour: siens.filter((m) => aCotise(m.vendeur.id, tourAffiche))
            .length,
          // Ma clé, pour afficher le code des remises en espèces même sans réseau. Jamais celle des autres.
          maCle: moiMembre?.membre.cleConfirmation ?? null,
          membres: siens.map((m) => ({
            ...collegueDto(m.vendeur, reputations.get(m.vendeur.id)),
            ordre: m.membre.ordre,
            moi: m.vendeur.id === moi.id,
            aCotise: aCotise(m.vendeur.id, tourAffiche),
            // Où lui envoyer l'argent quand c'est son tour.
            operateur: m.membre.operateur,
            numeroMobile: m.membre.numeroMobile ?? m.vendeur.telephone,
            reglesAcceptees: m.membre.reglesAccepteesLe !== null,
            fiabilite: fiables.get(m.vendeur.id),
            // Tours passés sans cotisation, pour que l'organisatrice relance.
            toursEnRetard: Array.from(
              { length: Math.max(tourAffiche - 1, 0) },
              (_, i) => i + 1,
            ).filter((t) => !aCotise(m.vendeur.id, t)),
          })),
          // Tout le groupe voit les paiements : Pata sert de cahier commun et de tiers de confiance.
          paiements: leurs.map((p) => ({
            id: p.id,
            tour: p.tour,
            payeurId: p.payeurId,
            receveurId: p.receveurId,
            montant: p.montant,
            devise: p.devise,
            mode: p.mode,
            operateur: p.operateur,
            referenceTransaction: p.referenceTransaction,
            statut: p.statut,
            codeEchoue: p.codeEchoue,
            dateDeclarationLocal: p.dateDeclarationLocal,
            valideLe: p.valideLe,
            motifLitige: p.motifLitige,
          })),
          creeLe: l.creeLe,
        };
      })
      .sort(
        (a, b) =>
          Number(a.terminee) - Number(b.terminee) ||
          b.creeLe.getTime() - a.creeLe.getTime(),
      );
  }
}
