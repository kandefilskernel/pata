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
  remisesPot,
  remplacementsLikelemba,
  sortiesCaisseSociale,
  toursLikelemba,
  vendeurs,
  type Likelemba,
  type Vendeur,
} from '../db/schema.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';
import { position } from './calendrier-likelemba.js';
import { jourLocal } from './etat-credit.js';
import { fiabilite } from './fiabilite.js';
import { amendeDeRetard, cotisationDe, progressionObjectif, Tours } from './likelemba-regles.js';
import { potARemettre } from './remise-pot.js';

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
    if (!likelemba) throw new NotFoundException('Tontine introuvable');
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
      throw new NotFoundException('Tontine introuvable');
    return membres;
  }

  /** Qui reçoit à chaque tour de cette likelemba. */
  async tours(likelembaId: string): Promise<Tours> {
    return new Tours(
      await this.db
        .select({ tour: toursLikelemba.tour, vendeurId: toursLikelemba.vendeurId })
        .from(toursLikelemba)
        .where(eq(toursLikelemba.likelembaId, likelembaId)),
    );
  }

  /**
   * Le premier pot d'un tour d'avant [avantTour] qui n'est pas encore remis et confirmé, ou null.
   * Tant qu'il existe, le groupe n'avance pas : pas de nouvelle cotisation pour les tours suivants.
   */
  async potEnAttente(likelembaId: string, createurId: string, avantTour: number): Promise<{ tour: number; nom: string | null } | null> {
    if (avantTour <= 1) return null;
    const tours = await this.tours(likelembaId);
    const paiements = await this.db.select().from(paiementsLikelemba).where(eq(paiementsLikelemba.likelembaId, likelembaId));
    const recues = await this.db
      .select({ tour: remisesPot.tour, beneficiaireId: remisesPot.beneficiaireId })
      .from(remisesPot)
      .where(and(eq(remisesPot.likelembaId, likelembaId), eq(remisesPot.statut, 'recue')));
    for (let t = 1; t < Math.min(avantTour, tours.nombre + 1); t++) {
      const dus = potARemettre({
        beneficiaires: tours.qui(t),
        organisatriceId: createurId,
        paiements: paiements.filter((p) => p.tour === t),
      });
      for (const benefId of dus.keys()) {
        if (recues.some((r) => r.tour === t && r.beneficiaireId === benefId)) continue;
        const [v] = await this.db.select({ nom: vendeurs.nom }).from(vendeurs).where(eq(vendeurs.id, benefId));
        return { tour: t, nom: v?.nom ?? null };
      }
    }
    return null;
  }

  /** Fiabilité et score de tontine de chaque vendeur, toutes likelembas confondues. */
  async fiabilites(vendeurIds: string[]) {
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
    const lignesTours = await this.db
      .select()
      .from(toursLikelemba)
      .where(inArray(toursLikelemba.likelembaId, ids));
    const payes = await this.db
      .select()
      .from(cotisations)
      .where(inArray(cotisations.likelembaId, ids));
    const paiements = await this.db
      .select()
      .from(paiementsLikelemba)
      .where(inArray(paiementsLikelemba.likelembaId, ids))
      .orderBy(desc(paiementsLikelemba.creeLe));
    const remises = await this.db
      .select()
      .from(remisesPot)
      .where(inArray(remisesPot.likelembaId, ids))
      .orderBy(desc(remisesPot.creeLe));
    // Noms de qui a payé et reçu : une remplacée a quitté le groupe, son paiement reste dans le cahier.
    const idsPaiements = [...new Set([...paiements.flatMap((p) => [p.payeurId, p.receveurId]), ...remises.map((r) => r.beneficiaireId)])];
    const nomsPaiements = new Map(
      idsPaiements.length === 0
        ? []
        : (
            await this.db.select({ id: vendeurs.id, nom: vendeurs.nom }).from(vendeurs).where(inArray(vendeurs.id, idsPaiements))
          ).map((v) => [v.id, v.nom]),
    );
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
        const tours = new Tours(lignesTours.filter((t) => t.likelembaId === l.id));
        const pos = position(l.debut, l.frequence, tours.nombre, aujourdhui);
        const partsDe = new Map(siens.map((m) => [m.vendeur.id, m.membre.demiParts]));
        const nomDe = (id: string) => siens.find((m) => m.vendeur.id === id)?.vendeur.nom ?? null;
        const tourAffiche = Math.max(pos.tour, 1);
        const aCotise = (vendeurId: string, tour: number) =>
          payes.some(
            (p) =>
              p.likelembaId === l.id &&
              p.vendeurId === vendeurId &&
              p.tour === tour,
          );
        // Qui reçoit ce tour : une personne, ou deux qui partagent (demi-part).
        const beneficiaires = tours
          .qui(tourAffiche)
          .map((id) => siens.find((m) => m.vendeur.id === id))
          .filter((m) => m !== undefined);
        const beneficiaire = beneficiaires[0];
        const moiMembre = siens.find((m) => m.vendeur.id === moi.id);
        const leurs = paiements.filter((p) => p.likelembaId === l.id);
        const sesCotisations = payes.filter((p) => p.likelembaId === l.id);
        const sesRemises = remises.filter((r) => r.likelembaId === l.id);
        // Pots à remettre : pour chaque tour commencé, ce qu'il reste à remettre à chaque bénéficiaire (preuve pas encore confirmée).
        const dernierTour = pos.terminee ? tours.nombre : pos.tour;
        const potsARemettre = Array.from({ length: dernierTour }, (_, i) => i + 1).flatMap((t) =>
          [...potARemettre({
            beneficiaires: tours.qui(t),
            organisatriceId: l.createurId,
            paiements: leurs.filter((p) => p.tour === t),
          })]
            .filter(([benefId]) => !sesRemises.some((r) => r.tour === t && r.beneficiaireId === benefId && r.statut === 'recue'))
            .map(([benefId, montant]) => ({
              tour: t,
              beneficiaireId: benefId,
              beneficiaire: nomDe(benefId),
              montant,
              remiseId: sesRemises.find((r) => r.tour === t && r.beneficiaireId === benefId)?.id ?? null,
              statut: sesRemises.find((r) => r.tour === t && r.beneficiaireId === benefId)?.statut ?? 'a_remettre',
            })),
        );
        const sesSorties = sorties.filter((s) => s.sortie.likelembaId === l.id);
        // Caisse sociale : chaque cotisation notée apporte aussi la part de la caisse (remise à l'organisatrice).
        // Avec deux parts on donne deux fois la part de la caisse, avec une demi-part la moitié.
        const caisseParTour = l.caisseSociale;
        const entreesCaisse = caisseParTour
          ? sesCotisations.reduce((total, c) => total + cotisationDe(caisseParTour, partsDe.get(c.vendeurId) ?? 2), 0)
          : 0;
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
              tourDemandeur: e.tourDemandeur,
              tourAutre: e.tourAutre,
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
          // Ce que reçoit le bénéficiaire à chaque tour : une cotisation par part (= par tour).
          // À un tour partagé, chacune des deux en reçoit la moitié.
          cagnotte: l.montant * tours.nombre,
          nombreTours: tours.nombre,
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
          // Les deux à un tour partagé : on paie alors l'organisatrice, qui remet la moitié à chacune.
          beneficiaires: beneficiaires.map((b) => collegueDto(b.vendeur, reputations.get(b.vendeur.id))),
          tourPartage: beneficiaires.length > 1,
          cotisesCeTour: siens.filter((m) => aCotise(m.vendeur.id, tourAffiche))
            .length,
          // Mon objectif et où j'en suis : privé, jamais montré aux autres membres.
          monObjectif: moiMembre?.membre.objectif
            ? {
                cle: moiMembre.membre.objectif,
                ...progressionObjectif({
                  nombreTours: tours.nombre,
                  sesTours: tours.de(moi.id),
                  toursCotises: sesCotisations.filter((c) => c.vendeurId === moi.id).map((c) => c.tour),
                  toursRecus: sesRemises
                    .filter((r) => r.beneficiaireId === moi.id && r.statut === 'recue')
                    .map((r) => r.tour),
                  demiParts: moiMembre.membre.demiParts,
                  cagnotte: l.montant * tours.nombre,
                  tourEnCours: pos.terminee ? tours.nombre + 1 : tourAffiche,
                }),
              }
            : null,
          // Ma clé, pour afficher le code des remises en espèces même sans réseau. Jamais celle des autres.
          maCle: moiMembre?.membre.cleConfirmation ?? null,
          membres: siens.map((m) => {
            const sesTours = tours.de(m.vendeur.id);
            return {
            ...collegueDto(m.vendeur, reputations.get(m.vendeur.id)),
            ordre: m.membre.ordre,
            // Tous ses tours (deux avec deux parts), sa part et ce qu'il cotise à chaque tour.
            tours: sesTours,
            demiParts: m.membre.demiParts,
            cotisation: cotisationDe(l.montant, m.membre.demiParts),
            // Demi-part : avec qui elle partage son tour.
            partageAvec:
              m.membre.demiParts === 1
                ? nomDe(sesTours.flatMap((t) => tours.qui(t)).find((id) => id !== m.vendeur.id) ?? '')
                : null,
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
                  tourEnCours: pos.terminee ? tours.nombre : pos.tour,
                  sesTours,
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
            ).filter((t) => !sesTours.includes(t) && !aCotise(m.vendeur.id, t)),
            };
          }),
          // Tout le groupe voit les paiements : Pata sert de cahier commun et de tiers de confiance.
          paiements: leurs.map((p) => ({
            id: p.id,
            tour: p.tour,
            payeurId: p.payeurId,
            payeur: nomsPaiements.get(p.payeurId) ?? null,
            receveurId: p.receveurId,
            receveur: nomsPaiements.get(p.receveurId) ?? null,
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
          // Le pot remis à chaque bénéficiaire, avec sa preuve et sa confirmation : visible de tout le groupe.
          remises: sesRemises.map((r) => ({
            id: r.id,
            tour: r.tour,
            beneficiaireId: r.beneficiaireId,
            beneficiaire: nomsPaiements.get(r.beneficiaireId) ?? null,
            montant: r.montant,
            devise: r.devise,
            mode: r.mode,
            operateur: r.operateur,
            referenceTransaction: r.referenceTransaction,
            statut: r.statut,
            motifLitige: r.motifLitige,
            recueLe: r.recueLe,
            trancheParEquipe: r.trancheParId !== null,
            creeLe: r.creeLe,
          })),
          potsARemettre,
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
