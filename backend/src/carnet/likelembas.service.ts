import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../db/database.js';
import {
  cotisations,
  echangesTour,
  likelembas,
  membresLikelemba,
  paiementsLikelemba,
  remplacementsLikelemba,
  sortiesCaisseSociale,
  vendeurs,
  type Likelemba,
  type Vendeur,
} from '../db/schema.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';
import { fiabilite } from './fiabilite.js';
import { amendeDeRetard } from './likelemba-regles.js';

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
    // Les noms viennent des vendeurs : celui qui a échangé peut avoir quitté le groupe depuis.
    const demandeurs = alias(vendeurs, 'demandeur');
    const autres = alias(vendeurs, 'autre');
    const echanges = await this.db
      .select({ e: echangesTour, demandeur: demandeurs.nom, autre: autres.nom })
      .from(echangesTour)
      .innerJoin(demandeurs, eq(demandeurs.id, echangesTour.demandeurId))
      .innerJoin(autres, eq(autres.id, echangesTour.autreId))
      .where(inArray(echangesTour.likelembaId, ids))
      .orderBy(desc(echangesTour.creeLe));
    const sorties = await this.db
      .select({ sortie: sortiesCaisseSociale, nom: vendeurs.nom })
      .from(sortiesCaisseSociale)
      .innerJoin(vendeurs, eq(vendeurs.id, sortiesCaisseSociale.beneficiaireId))
      .where(inArray(sortiesCaisseSociale.likelembaId, ids))
      .orderBy(desc(sortiesCaisseSociale.creeLe));
    const sortantes = alias(vendeurs, 'sortante');
    const remplacantes = alias(vendeurs, 'remplacante');
    const remplacements = await this.db
      .select({ r: remplacementsLikelemba, sortante: sortantes.nom, remplacante: remplacantes.nom })
      .from(remplacementsLikelemba)
      .innerJoin(sortantes, eq(sortantes.id, remplacementsLikelemba.sortantId))
      .innerJoin(remplacantes, eq(remplacantes.id, remplacementsLikelemba.remplacanteId))
      .where(inArray(remplacementsLikelemba.likelembaId, ids))
      .orderBy(desc(remplacementsLikelemba.creeLe));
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
        const sesCotisations = payes.filter((p) => p.likelembaId === l.id);
        const sesSorties = sorties.filter((s) => s.sortie.likelembaId === l.id);
        // Caisse sociale : chaque cotisation notée apporte aussi la part de la caisse (remise à l'organisatrice).
        const entreesCaisse = l.caisseSociale ? l.caisseSociale * sesCotisations.length : 0;
        const sortiesCaisse = sesSorties.reduce((total, s) => total + s.sortie.montant, 0);
        return {
          id: l.id,
          nom: l.nom,
          montant: l.montant,
          devise: l.devise,
          frequence: l.frequence,
          debut: l.debut,
          regles: l.regles,
          ordreTire: l.ordreTire,
          amendeParJour: l.amendeParJour,
          cycle: l.cycle,
          precedenteId: l.precedenteId,
          caisseSociale: l.caisseSociale
            ? {
                parTour: l.caisseSociale,
                entrees: entreesCaisse,
                solde: entreesCaisse - sortiesCaisse,
                sorties: sesSorties.map((s) => ({
                  id: s.sortie.id,
                  beneficiaire: s.nom,
                  montant: s.sortie.montant,
                  motif: s.sortie.motif,
                  creeLe: s.sortie.creeLe,
                })),
              }
            : null,
          // Échanges de tours : en attente, puis les réponses (tout le groupe voit qui a échangé).
          echanges: echanges
            .filter(({ e }) => e.likelembaId === l.id)
            .slice(0, 10)
            .map(({ e, demandeur, autre }) => ({
              id: e.id,
              demandeurId: e.demandeurId,
              demandeur,
              autreId: e.autreId,
              autre,
              motif: e.motif,
              statut: e.statut,
              creeLe: e.creeLe,
            })),
          remplacements: remplacements
            .filter((r) => r.r.likelembaId === l.id)
            .map((r) => ({ sortante: r.sortante, remplacante: r.remplacante, ordre: r.r.ordre, creeLe: r.r.creeLe })),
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
            // Amende de retard (si le groupe en a fixé une), calculée pareil pour tout le monde.
            amende: l.amendeParJour
              ? amendeDeRetard({
                  debut: l.debut,
                  frequence: l.frequence,
                  tourEnCours: pos.terminee ? siens.length : pos.tour,
                  sonTour: m.membre.ordre,
                  parJour: l.amendeParJour,
                  aujourdhui,
                  cotisations: sesCotisations
                    .filter((c) => c.vendeurId === m.vendeur.id)
                    .map((c) => ({ tour: c.tour, jour: jourLocal(c.creeLe) })),
                })
              : null,
            // Tours passés sans cotisation, pour que l'organisatrice relance (pas le tour où il reçoit).
            toursEnRetard: Array.from(
              { length: Math.max(tourAffiche - 1, 0) },
              (_, i) => i + 1,
            ).filter((t) => t !== m.membre.ordre && !aCotise(m.vendeur.id, t)),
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
