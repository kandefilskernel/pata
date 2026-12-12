import { Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { and, count, eq, exists, gte, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../db/database.js';
import {
  annonces,
  commandesGroupees,
  demandes,
  demandesLogement,
  marches,
  notifications,
  likelembas,
  membresLikelemba,
  paiementsLikelemba,
  participations,
  prets,
  produits,
  recommandations,
  reponses,
  reponsesLogement,
  stocks,
  vendeurs,
} from '../db/schema.js';
import { argent } from '../carnet/devise.js';
import { estArticleEnPhoto } from '../demandes/article-en-photo.js';
import { couvreQuartier } from '../logement/quartiers.js';
import { estOuvert } from '../vendeurs/heures.js';
import { AlerteService } from './alerte.service.js';
import {
  FILE_DIFFUSION,
  MESSAGE,
  type TravailAnnonce,
  type TravailCommande,
  type TravailLikelemba,
  type TravailInfoLikelemba,
  type TravailPaiementLikelemba,
  type TravailDiffusion,
  type TravailPenurie,
  type TravailLogement,
  type TravailPret,
  type TravailRecommandation,
  type TravailReponseLogement,
  type TravailReponse,
} from './files.js';

const auteurs = alias(vendeurs, 'auteurs');
const sources = alias(vendeurs, 'sources');
const destinations = alias(vendeurs, 'destinations');
const grossistes = alias(vendeurs, 'grossistes');
const preteurs = alias(vendeurs, 'preteurs');
const emprunteurs = alias(vendeurs, 'emprunteurs');

/** Messages aux vendeurs, envoyés en arrière-plan (push, ou SMS quand c'est urgent). */
@Processor(FILE_DIFFUSION, { concurrency: 5 })
export class DiffusionProcessor extends WorkerHost {
  private readonly logger = new Logger(DiffusionProcessor.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly alertes: AlerteService,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case MESSAGE.diffuser:
        return this.diffuser(job.data as TravailDiffusion);
      case MESSAGE.reponse:
        return this.reponse(job.data as TravailReponse);
      case MESSAGE.recommandation:
        return this.recommandation(job.data as TravailRecommandation);
      case MESSAGE.confirmation:
        return this.confirmation(job.data as TravailRecommandation);
      case MESSAGE.penurie:
        return this.penurie(job.data as TravailPenurie);
      case MESSAGE.commandeOuverte:
      case MESSAGE.commandeEnvoyee:
      case MESSAGE.commandePrix:
      case MESSAGE.commandeLivree:
      case MESSAGE.commandeAnnulee:
      case MESSAGE.commandeAnnuleeEquipe:
        return this.commande(job.name, job.data as TravailCommande);
      case MESSAGE.annonce:
        return this.annonce(job.data as TravailAnnonce);
      case MESSAGE.pret:
      case MESSAGE.pretReponse:
      case MESSAGE.pretRendu:
        return this.pret(job.name, job.data as TravailPret, new Date(job.timestamp));
      case MESSAGE.likelemba:
        return this.likelemba(job.data as TravailLikelemba);
      case MESSAGE.paiementLikelemba:
        return this.paiementLikelemba(job.data as TravailPaiementLikelemba);
      case MESSAGE.infoLikelemba:
        return this.infoLikelemba(job.data as TravailInfoLikelemba, new Date(job.timestamp));
      case MESSAGE.logement:
        return this.logement(job.data as TravailLogement);
      case MESSAGE.reponseLogement:
        return this.reponseLogement(job.data as TravailReponseLogement);
    }
  }

  /**
   * « Je cherche une maison à Matete » : les commissionnaires de la ville qui couvrent ce quartier sont prévenus
   * (message dans l'application, push, et SMS s'ils n'ont pas le push). Un réessai ne prévient personne deux fois.
   */
  private async logement({ demandeLogementId }: TravailLogement): Promise<void> {
    const [ligne] = await this.db
      .select({ demande: demandesLogement, auteur: vendeurs })
      .from(demandesLogement)
      .innerJoin(vendeurs, eq(vendeurs.id, demandesLogement.auteurId))
      .where(eq(demandesLogement.id, demandeLogementId));
    if (!ligne || ligne.demande.statut !== 'ouverte') return;
    const { demande, auteur } = ligne;
    const commissionnaires = (
      await this.db
        .select()
        .from(vendeurs)
        .where(
          and(
            eq(vendeurs.metier, 'commissionnaire'),
            sql`lower(trim(${vendeurs.ville})) = lower(${demande.ville.trim()})`,
            eq(vendeurs.suspendu, false),
            ne(vendeurs.id, auteur.id),
            isNotNull(vendeurs.nom),
          ),
        )
        .limit(500)
    ).filter((c) => couvreQuartier(c.emplacement, demande.quartier));
    if (commissionnaires.length === 0) return;

    const deja = await this.db
      .select({ vendeurId: notifications.vendeurId })
      .from(notifications)
      .where(and(eq(notifications.demandeLogementId, demande.id), eq(notifications.type, 'logement')));
    const nouveaux = commissionnaires.filter((c) => !deja.some((d) => d.vendeurId === c.id));
    if (nouveaux.length === 0) return;
    await this.db
      .insert(notifications)
      .values(nouveaux.map((c) => ({ vendeurId: c.id, type: 'logement' as const, demandeLogementId: demande.id })));
    const budget = argent(demande.budgetMax, demande.devise);
    const chambres = demande.chambres ? `${demande.chambres} chambres, ` : '';
    await this.alertes.prevenir(
      nouveaux,
      {
        titre: `Cherche une maison à ${demande.quartier}`,
        corps: `${auteur.nom ?? 'Un vendeur'} : ${chambres}${budget} par mois maximum`,
        donnees: { type: 'logement', demandeLogementId: demande.id },
      },
      `Pata Leo : ${auteur.nom ?? 'un vendeur'} cherche une maison à ${demande.quartier} (${chambres}${budget} max). Ouvrez l'application pour répondre.`,
    );
  }

  /** Un commissionnaire répond : la personne qui cherche est prévenue (push, SMS à défaut). */
  private async reponseLogement({ reponseLogementId }: TravailReponseLogement): Promise<void> {
    const [ligne] = await this.db
      .select({ reponse: reponsesLogement, demande: demandesLogement, commissionnaire: vendeurs })
      .from(reponsesLogement)
      .innerJoin(demandesLogement, eq(demandesLogement.id, reponsesLogement.demandeId))
      .innerJoin(vendeurs, eq(vendeurs.id, reponsesLogement.commissionnaireId))
      .where(eq(reponsesLogement.id, reponseLogementId));
    if (!ligne || ligne.demande.statut !== 'ouverte') return;
    const [auteur] = await this.db.select().from(vendeurs).where(eq(vendeurs.id, ligne.demande.auteurId));
    if (!auteur) return;
    const nom = ligne.commissionnaire.nom ?? 'Un commissionnaire';
    await this.alertes.prevenir(
      [auteur],
      {
        titre: `${nom} a une réponse pour votre maison`,
        corps: `Vous cherchiez à ${ligne.demande.quartier}`,
        donnees: { type: 'logement', demandeLogementId: ligne.demande.id },
      },
      `Pata Leo : ${nom} peut vous aider pour votre maison à ${ligne.demande.quartier}. Ouvrez l'application.`,
    );
  }

  /** Commandes groupées (section 5.3) : chacun est prévenu à chaque étape. Push, et SMS pour le grossiste. */
  private async commande(etape: string, { commandeId }: TravailCommande): Promise<void> {
    const [ligne] = await this.db
      .select({ commande: commandesGroupees, produit: produits, createur: vendeurs, grossiste: grossistes, marche: marches.nom })
      .from(commandesGroupees)
      .innerJoin(produits, eq(produits.id, commandesGroupees.produitId))
      .innerJoin(vendeurs, eq(vendeurs.id, commandesGroupees.createurId))
      .innerJoin(grossistes, eq(grossistes.id, commandesGroupees.grossisteId))
      .innerJoin(marches, eq(marches.id, commandesGroupees.marcheId))
      .where(eq(commandesGroupees.id, commandeId));
    if (!ligne) return;
    const { commande, produit, createur, grossiste, marche } = ligne;
    const participants = await this.db
      .select({ vendeur: vendeurs, quantite: participations.quantite })
      .from(participations)
      .innerJoin(vendeurs, eq(vendeurs.id, participations.vendeurId))
      .where(eq(participations.commandeId, commandeId));
    const total = participants.reduce((s, p) => s + p.quantite, 0);
    const unite = produit.unite ? ` ${produit.unite}` : '';
    const donnees = { type: 'commande', commandeId };
    const noter = (cibles: (typeof vendeurs.$inferSelect)[]) =>
      cibles.length
        ? this.db.insert(notifications).values(cibles.map((v) => ({ vendeurId: v.id, type: 'commande' as const, commandeId })))
        : Promise.resolve();

    if (etape === MESSAGE.commandeOuverte) {
      // Les collègues concernés du marché, comme pour une demande : même catégorie ou même produit en stock.
      const collegues = (
        await this.db
          .select()
          .from(vendeurs)
          .where(
            and(
              eq(vendeurs.marcheId, commande.marcheId),
              eq(vendeurs.reseauActif, true),
              eq(vendeurs.suspendu, false),
              ne(vendeurs.id, createur.id),
              isNotNull(vendeurs.nom),
              or(
                produit.categorie ? sql`lower(${vendeurs.categoriePrincipale}) = lower(${produit.categorie})` : sql`true`,
                exists(
                  this.db
                    .select({ un: sql`1` })
                    .from(stocks)
                    .where(and(eq(stocks.vendeurId, vendeurs.id), eq(stocks.produitId, produit.id))),
                ),
              ),
            ),
          )
      ).filter((v) => estOuvert(v.heuresOuverture) !== false);
      await noter(collegues);
      await this.alertes.prevenir(collegues, {
        titre: `Commande groupée : ${produit.nom}`,
        corps: `${createur.nom} commande chez ${grossiste.nom}. Joignez-vous avant la date limite.`,
        donnees,
      });
      return;
    }

    const autres = participants.map((p) => p.vendeur).filter((v) => v.id !== createur.id);
    if (etape === MESSAGE.commandeEnvoyee) {
      await noter([grossiste, ...participants.map((p) => p.vendeur)]);
      await this.alertes.prevenir(
        [grossiste],
        {
          titre: `Commande groupée de ${marche}`,
          corps: `${total}${unite} de ${produit.nom}, ${participants.length} vendeur(s)`,
          donnees,
        },
        `Pata Leo : commande groupée du marché ${marche} : ${total}${unite} de ${produit.nom} pour ${participants.length} vendeur(s). Détail dans Pata Leo.`,
      );
      await this.alertes.prevenir(participants.map((p) => p.vendeur), {
        titre: `Commande envoyée à ${grossiste.nom}`,
        corps: `${total}${unite} de ${produit.nom} au total`,
        donnees,
      });
    } else if (etape === MESSAGE.commandePrix) {
      const cibles = participants.map((p) => p.vendeur);
      await noter(cibles);
      await this.alertes.prevenir(cibles, {
        titre: `${grossiste.nom} : ${commande.prixUnitaire} FC${unite ? ` par${unite}` : ' l’unité'}`,
        corps: `Commande groupée de ${produit.nom}`,
        donnees,
      });
    } else if (etape === MESSAGE.commandeLivree) {
      const cibles = participants.map((p) => p.vendeur);
      await noter(cibles);
      await this.alertes.prevenir(cibles, { titre: `${produit.nom} : commande livrée`, corps: `Par ${grossiste.nom}`, donnees });
    } else if (etape === MESSAGE.commandeAnnulee) {
      await noter(autres);
      await this.alertes.prevenir(autres, {
        titre: `Commande groupée annulée : ${produit.nom}`,
        corps: `${createur.nom} a annulé la commande`,
        donnees,
      });
    } else if (etape === MESSAGE.commandeAnnuleeEquipe) {
      const cibles = [createur, ...autres, grossiste];
      await noter(cibles);
      await this.alertes.prevenir(cibles, {
        titre: `Commande groupée annulée : ${produit.nom}`,
        corps: 'L’équipe Pata Leo a annulé cette commande. Rien n’est à payer.',
        donnees,
      });
    }
    this.logger.log(`Commande ${commandeId} : ${etape}`);
  }

  /**
   * « Prévenir tout le réseau » (section 5.1) : la demande part vers les vendeurs concernés,
   * c'est-à-dire ceux du même marché, réseau activé, qui vendent cette catégorie ou ont déjà ce produit.
   * Les étals fermés ne sont pas dérangés (heures d'ouverture, section 5.2).
   */
  private async diffuser({ demandeId }: TravailDiffusion): Promise<void> {
    const [ligne] = await this.db
      .select({ demande: demandes, produit: produits, auteur: vendeurs })
      .from(demandes)
      .innerJoin(produits, eq(produits.id, demandes.produitId))
      .innerJoin(vendeurs, eq(vendeurs.id, demandes.vendeurId))
      .where(eq(demandes.id, demandeId));
    if (!ligne || ligne.demande.statut !== 'ouverte') return;
    const { demande, produit, auteur } = ligne;
    const marcheId = auteur.marcheId;
    if (!marcheId) return;

    const concernes = or(
      produit.categorie
        ? sql`lower(${vendeurs.categoriePrincipale}) = lower(${produit.categorie})`
        : sql`true`,
      exists(
        this.db
          .select({ un: sql`1` })
          .from(stocks)
          .where(and(eq(stocks.vendeurId, vendeurs.id), eq(stocks.produitId, produit.id))),
      ),
    );
    const destinataires = (
      await this.db
        .select()
        .from(vendeurs)
        .where(
          and(
            eq(vendeurs.marcheId, marcheId),
            eq(vendeurs.reseauActif, true), eq(vendeurs.suspendu, false),
            ne(vendeurs.id, auteur.id),
            isNotNull(vendeurs.nom),
            concernes,
          ),
        )
    ).filter((v) => estOuvert(v.heuresOuverture) !== false);
    if (destinataires.length === 0) {
      this.logger.log(`Demande ${demande.id} : aucun vendeur concerné et ouvert dans le marché`);
      return;
    }

    // Une notification par vendeur et par demande : en cas de réessai, personne n'est prévenu deux fois.
    const nouvelles = await this.db
      .insert(notifications)
      .values(destinataires.map((v) => ({ vendeurId: v.id, type: 'demande' as const, demandeId: demande.id })))
      .onConflictDoNothing()
      .returning({ vendeurId: notifications.vendeurId });
    const aPrevenir = new Set(nouvelles.map((n) => n.vendeurId));
    const cibles = destinataires.filter((v) => aPrevenir.has(v.id));

    // Demande « photo seule » : on ne connaît pas le nom, la photo (dans Pata Leo) dit ce qu'on cherche.
    const enPhoto = estArticleEnPhoto(produit.nom);
    await this.alertes.prevenir(
      cibles,
      {
        titre: enPhoto ? `${auteur.nom} cherche cet article (photo)` : `${auteur.nom} cherche : ${produit.nom}`,
        corps: `${auteur.emplacement ?? ''} · Répondez Oui ou Non`,
        donnees: { type: 'demande', demandeId: demande.id },
      },
      enPhoto
        ? `Pata Leo : ${auteur.nom} (${auteur.emplacement ?? 'votre marché'}) cherche un article, photo dans Pata Leo. Si vous l'avez, appelez le ${auteur.telephone}.`
        : `Pata Leo : ${auteur.nom} (${auteur.emplacement ?? 'votre marché'}) cherche ${produit.nom}. Si vous en avez, appelez le ${auteur.telephone}.`,
    );
    this.logger.log(`Demande ${demande.id} diffusée à ${cibles.length} vendeur(s)`);
  }

  /** Un collègue répond « J'en ai » : le vendeur qui cherche est prévenu tout de suite (son client attend). */
  private async reponse({ reponseId }: TravailReponse): Promise<void> {
    const [ligne] = await this.db
      .select({ reponse: reponses, demande: demandes, produit: produits, repondant: vendeurs, auteur: auteurs })
      .from(reponses)
      .innerJoin(demandes, eq(demandes.id, reponses.demandeId))
      .innerJoin(produits, eq(produits.id, demandes.produitId))
      .innerJoin(vendeurs, eq(vendeurs.id, reponses.vendeurId))
      .innerJoin(auteurs, eq(auteurs.id, demandes.vendeurId))
      .where(eq(reponses.id, reponseId));
    if (!ligne || !ligne.reponse.disponible) return; // un « Non » ne dérange personne
    const { demande, produit, repondant, auteur } = ligne;

    if (await this.dejaPrevenu(auteur.id, { reponseId })) return;
    await this.db
      .insert(notifications)
      .values({ vendeurId: auteur.id, type: 'reponse', demandeId: demande.id, reponseId });
    await this.alertes.prevenir(
      [auteur],
      {
        titre: estArticleEnPhoto(produit.nom) ? `${repondant.nom} a cet article` : `${repondant.nom} a : ${produit.nom}`,
        corps: `${repondant.emplacement ?? ''} · Touchez pour l’appeler`,
        donnees: { type: 'reponse', demandeId: demande.id },
      },
      `Pata Leo : ${repondant.nom} (${repondant.emplacement ?? 'votre marché'}) a ${estArticleEnPhoto(produit.nom) ? 'l’article de votre photo' : produit.nom}. Appelez le ${repondant.telephone}.`,
    );
  }

  /** Un collègue m'envoie un client : je confirmerai la vente (section 9.4). */
  private async recommandation({ recommandationId }: TravailRecommandation): Promise<void> {
    const ligne = await this.chargerRecommandation(recommandationId);
    if (!ligne || ligne.recommandation.confirmee !== null) return;
    const { source, destination, produit } = ligne;

    if (await this.dejaPrevenu(destination.id, { recommandationId })) return;
    await this.db
      .insert(notifications)
      .values({ vendeurId: destination.id, type: 'recommandation', recommandationId });
    const quoi = produit ? ` pour ${produit.nom}` : '';
    await this.alertes.prevenir(
      [destination],
      {
        titre: `${source.nom} vous envoie un client${quoi}`,
        corps: 'Après la vente, confirmez dans Pata Leo',
        donnees: { type: 'recommandation', recommandationId },
      },
      `Pata Leo : ${source.nom} (${source.emplacement ?? 'votre marché'}) vous envoie un client${quoi}. Confirmez la vente dans Pata Leo.`,
    );
  }

  /** Le collègue a répondu : le vendeur qui a recommandé voit son dépannage compté (ou non). */
  private async confirmation({ recommandationId }: TravailRecommandation): Promise<void> {
    const ligne = await this.chargerRecommandation(recommandationId);
    if (!ligne || ligne.recommandation.confirmee === null) return;
    const { recommandation, source, destination } = ligne;

    if (await this.dejaPrevenu(source.id, { recommandationId })) return;
    await this.db.insert(notifications).values({ vendeurId: source.id, type: 'recommandation', recommandationId });
    await this.alertes.prevenir([source], {
      titre: recommandation.confirmee
        ? `${destination.nom} a confirmé la vente. Merci !`
        : `${destination.nom} n’a pas confirmé la vente`,
      corps: recommandation.prime ? `Prime : ${recommandation.prime} FC` : 'Touchez pour noter ce dépannage',
      donnees: { type: 'recommandation', recommandationId },
    });
  }

  /** « Il vous reste peu d'huile, 3 vendeurs en ont » (section 5.2). Push seulement. */
  private async penurie({ vendeurId, produitId }: TravailPenurie): Promise<void> {
    const [ligne] = await this.db
      .select({ vendeur: vendeurs, produit: produits, etat: stocks.etat })
      .from(stocks)
      .innerJoin(vendeurs, eq(vendeurs.id, stocks.vendeurId))
      .innerJoin(produits, eq(produits.id, stocks.produitId))
      .where(and(eq(stocks.vendeurId, vendeurId), eq(stocks.produitId, produitId)));
    if (!ligne || ligne.etat === 'j_en_ai' || !ligne.vendeur.marcheId || !ligne.vendeur.reseauActif) return;
    const { vendeur, produit } = ligne;

    const [compte] = await this.db
      .select({ nombre: count() })
      .from(stocks)
      .innerJoin(vendeurs, eq(vendeurs.id, stocks.vendeurId))
      .where(
        and(
          eq(stocks.produitId, produitId),
          eq(stocks.etat, 'j_en_ai'),
          eq(vendeurs.marcheId, vendeur.marcheId!),
          eq(vendeurs.reseauActif, true), eq(vendeurs.suspendu, false),
          ne(vendeurs.id, vendeurId),
        ),
      );
    const nombre = compte?.nombre ?? 0;
    if (nombre === 0) return;

    await this.db.insert(notifications).values({ vendeurId, type: 'alerte', produitId });
    await this.alertes.prevenir([vendeur], {
      titre: `Il vous reste ${ligne.etat === 'peu' ? 'peu' : 'zéro'} : ${produit.nom}`,
      corps: `${nombre} vendeur${nombre > 1 ? 's' : ''} du marché en ${nombre > 1 ? 'ont' : 'a'}.`,
      donnees: { type: 'alerte', produitId },
    });
  }

  /**
   * Prêts de marchandise : l'emprunteur est prévenu du prêt (push, SMS s'il n'a pas le push :
   * il doit confirmer), le prêteur de sa réponse, l'emprunteur du retour noté.
   */
  private async pret(etape: string, { pretId }: TravailPret, depuis: Date): Promise<void> {
    const [ligne] = await this.db
      .select({ pret: prets, preteur: preteurs, emprunteur: emprunteurs })
      .from(prets)
      .innerJoin(preteurs, eq(preteurs.id, prets.preteurId))
      .innerJoin(emprunteurs, eq(emprunteurs.id, prets.emprunteurId))
      .where(eq(prets.id, pretId));
    if (!ligne) return;
    const { pret, preteur, emprunteur } = ligne;
    const destinataire = etape === MESSAGE.pretReponse ? preteur : emprunteur;

    // Travail réessayé après avoir déjà écrit la notification : on ne la double pas.
    const [deja] = await this.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.vendeurId, destinataire.id),
          eq(notifications.pretId, pretId),
          gte(notifications.creeLe, depuis),
        ),
      )
      .limit(1);
    if (deja) return;
    await this.db.insert(notifications).values({ vendeurId: destinataire.id, type: 'pret', pretId });

    const donnees = { type: 'pret', pretId };
    if (etape === MESSAGE.pret) {
      await this.alertes.prevenir(
        [emprunteur],
        { titre: `${preteur.nom} vous a prêté : ${pret.objet}`, corps: 'Confirmez dans Pata Leo que vous l’avez reçu', donnees },
        `Pata Leo : ${preteur.nom} note vous avoir prêté ${pret.objet}. Confirmez dans Pata Leo que vous l’avez reçu.`,
      );
    } else if (etape === MESSAGE.pretReponse) {
      await this.alertes.prevenir([preteur], {
        titre:
          pret.statut === 'en_cours'
            ? `${emprunteur.nom} confirme avoir reçu : ${pret.objet}`
            : `${emprunteur.nom} dit ne pas avoir reçu : ${pret.objet}`,
        corps: pret.statut === 'en_cours' ? 'Le prêt est noté dans votre carnet' : 'Appelez-le pour en parler',
        donnees,
      });
    } else {
      await this.alertes.prevenir([emprunteur], {
        titre: `${preteur.nom} a noté que vous avez rendu : ${pret.objet}`,
        corps: 'Merci pour l’entraide',
        donnees,
      });
    }
  }

  /** Les membres ajoutés à une likelemba sont prévenus (push seulement). */
  private async likelemba({ likelembaId }: TravailLikelemba): Promise<void> {
    const [likelemba] = await this.db.select().from(likelembas).where(eq(likelembas.id, likelembaId));
    if (!likelemba) return;
    const membres = await this.db
      .select({ vendeur: vendeurs })
      .from(membresLikelemba)
      .innerJoin(vendeurs, eq(vendeurs.id, membresLikelemba.vendeurId))
      .where(eq(membresLikelemba.likelembaId, likelembaId));
    const organisatrice = membres.find((m) => m.vendeur.id === likelemba.createurId)?.vendeur;
    const autres = membres.map((m) => m.vendeur).filter((v) => v.id !== likelemba.createurId);
    const deja = await this.db
      .select({ vendeurId: notifications.vendeurId })
      .from(notifications)
      .where(eq(notifications.likelembaId, likelembaId));
    const aPrevenir = autres.filter((v) => !deja.some((d) => d.vendeurId === v.id));
    if (aPrevenir.length === 0) return;
    await this.db
      .insert(notifications)
      .values(aPrevenir.map((v) => ({ vendeurId: v.id, type: 'likelemba' as const, likelembaId })));
    await this.alertes.prevenir(aPrevenir, {
      titre: `${organisatrice?.nom ?? 'Une collègue'} vous a ajouté à la tontine « ${likelemba.nom} »`,
      corps: `${argent(likelemba.montant, likelemba.devise)} par tour. Touchez pour voir votre tour.`,
      donnees: { type: 'likelemba', likelembaId },
    });
  }

  /** Message court à quelques membres d'une likelemba, gardé dans leurs messages (avec le texte). */
  private async infoLikelemba(
    { likelembaId, vendeurIds, titre, corps }: TravailInfoLikelemba,
    depuis: Date,
  ): Promise<void> {
    if (vendeurIds.length === 0) return;
    const deja = await this.db
      .select({ vendeurId: notifications.vendeurId })
      .from(notifications)
      // Un réessai de ce même travail ne prévient pas deux fois.
      .where(
        and(
          eq(notifications.likelembaId, likelembaId),
          eq(notifications.detail, titre),
          gte(notifications.creeLe, depuis),
        ),
      );
    const nouveaux = vendeurIds.filter((id) => !deja.some((d) => d.vendeurId === id));
    if (nouveaux.length === 0) return;
    await this.db
      .insert(notifications)
      .values(nouveaux.map((vendeurId) => ({ vendeurId, type: 'likelemba' as const, likelembaId, detail: titre })));
    const destinataires = await this.db.select().from(vendeurs).where(inArray(vendeurs.id, nouveaux));
    await this.alertes.prevenir(destinataires, { titre, corps, donnees: { type: 'likelemba', likelembaId } });
  }

  /**
   * Annonce de l'équipe Pata : à tous les vendeurs inscrits d'un marché (ou de tous les marchés), par lots,
   * sans prévenir deux fois la même personne si le travail est repris après une erreur.
   * Avertissement : à une seule vendeuse, avec un SMS si elle n'a pas le push.
   */
  private async annonce({ annonceId }: TravailAnnonce): Promise<void> {
    const [annonce] = await this.db.select().from(annonces).where(eq(annonces.id, annonceId));
    if (!annonce) return;
    const donnees = { type: 'annonce', annonceId };
    const titre = annonce.genre === 'avertissement' ? 'Avertissement de l’équipe Pata Leo' : 'Message de l’équipe Pata Leo';
    const corps = annonce.message.length > 140 ? `${annonce.message.slice(0, 137)}…` : annonce.message;

    if (annonce.vendeurId) {
      const [vendeur] = await this.db.select().from(vendeurs).where(eq(vendeurs.id, annonce.vendeurId));
      if (!vendeur || (await this.dejaPrevenuAnnonce(annonceId, [vendeur.id])).size > 0) return;
      await this.db.insert(notifications).values({ vendeurId: vendeur.id, type: 'annonce', annonceId });
      await this.alertes.prevenir([vendeur], { titre, corps, donnees }, `Pata Leo : ${annonce.message}`.slice(0, 300));
      await this.db.update(annonces).set({ destinataires: 1 }).where(eq(annonces.id, annonceId));
      return;
    }

    let apres = '00000000-0000-0000-0000-000000000000';
    let total = 0;
    for (;;) {
      const lot = await this.db
        .select()
        .from(vendeurs)
        .where(
          and(
            sql`${vendeurs.id} > ${apres}`,
            isNotNull(vendeurs.nom),
            eq(vendeurs.suspendu, false),
            annonce.marcheId ? eq(vendeurs.marcheId, annonce.marcheId) : undefined,
          ),
        )
        .orderBy(vendeurs.id)
        .limit(500);
      if (lot.length === 0) break;
      apres = lot[lot.length - 1].id;
      total += lot.length;
      const deja = await this.dejaPrevenuAnnonce(annonceId, lot.map((v) => v.id));
      const aPrevenir = lot.filter((v) => !deja.has(v.id));
      if (aPrevenir.length === 0) continue;
      await this.db
        .insert(notifications)
        .values(aPrevenir.map((v) => ({ vendeurId: v.id, type: 'annonce' as const, annonceId })));
      await this.alertes.prevenir(aPrevenir, { titre, corps, donnees });
    }
    await this.db.update(annonces).set({ destinataires: total }).where(eq(annonces.id, annonceId));
    this.logger.log(`Annonce ${annonceId} : ${total} vendeur(s)`);
  }

  private async dejaPrevenuAnnonce(annonceId: string, ids: string[]): Promise<Set<string>> {
    const lignes = await this.db
      .select({ vendeurId: notifications.vendeurId })
      .from(notifications)
      .where(and(eq(notifications.annonceId, annonceId), inArray(notifications.vendeurId, ids)));
    return new Set(lignes.map((l) => l.vendeurId));
  }

  /** Paiement de likelemba : le receveur confirme, le cotisant apprend la suite, l'organisatrice tranche les litiges. */
  private async paiementLikelemba({ paiementId }: TravailPaiementLikelemba): Promise<void> {
    const [ligne] = await this.db
      .select({ paiement: paiementsLikelemba, likelemba: likelembas })
      .from(paiementsLikelemba)
      .innerJoin(likelembas, eq(likelembas.id, paiementsLikelemba.likelembaId))
      .where(eq(paiementsLikelemba.id, paiementId));
    if (!ligne) return;
    const { paiement: p, likelemba: l } = ligne;
    const gens = await this.db
      .select()
      .from(vendeurs)
      .where(inArray(vendeurs.id, [p.payeurId, p.receveurId, l.createurId]));
    const payeur = gens.find((v) => v.id === p.payeurId);
    const receveur = gens.find((v) => v.id === p.receveurId);
    const organisatrice = gens.find((v) => v.id === l.createurId);
    if (!payeur || !receveur) return;
    const somme = argent(p.montant, p.devise);
    const titre = `Tontine « ${l.nom} »`;
    const donnees = { type: 'likelemba', likelembaId: l.id };
    switch (p.statut) {
      case 'declare':
        await this.alertes.prevenir([receveur], {
          titre,
          corps:
            p.mode === 'mobile_money'
              ? `${payeur.nom} dit vous avoir envoyé ${somme} (réf. ${p.referenceTransaction}). Vérifiez votre SMS et confirmez.`
              : `${payeur.nom} dit vous avoir remis ${somme} en espèces. Confirmez si c’est vrai.`,
          donnees,
        });
        return;
      case 'valide':
        await this.alertes.prevenir([payeur], { titre, corps: `${receveur.nom} a confirmé : ${somme} reçus. Votre reçu est prêt.`, donnees });
        return;
      case 'conteste':
        await this.alertes.prevenir([payeur], { titre, corps: `${receveur.nom} dit ne pas avoir reçu ${somme}. L’organisatrice va trancher.`, donnees });
        if (organisatrice && organisatrice.id !== payeur.id && organisatrice.id !== receveur.id) {
          await this.alertes.prevenir([organisatrice], {
            titre,
            corps: `Litige : ${receveur.nom} dit ne pas avoir reçu ${somme} de ${payeur.nom}. Touchez pour trancher.`,
            donnees,
          });
        }
        return;
      case 'rejete':
        await this.alertes.prevenir([payeur], { titre, corps: `Votre paiement de ${somme} a été refusé par l’organisatrice.`, donnees });
        return;
    }
  }

  private async chargerRecommandation(id: string) {
    const [ligne] = await this.db
      .select({ recommandation: recommandations, source: sources, destination: destinations, produit: produits })
      .from(recommandations)
      .innerJoin(sources, eq(sources.id, recommandations.vendeurSourceId))
      .innerJoin(destinations, eq(destinations.id, recommandations.vendeurDestinationId))
      .leftJoin(demandes, eq(demandes.id, recommandations.demandeId))
      .leftJoin(produits, eq(produits.id, demandes.produitId))
      .where(eq(recommandations.id, id));
    return ligne;
  }

  /** Évite un doublon si le travail est réessayé après avoir déjà écrit la notification. */
  private async dejaPrevenu(vendeurId: string, lien: { reponseId?: string; recommandationId?: string }): Promise<boolean> {
    const [existe] = await this.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.vendeurId, vendeurId),
          lien.reponseId ? eq(notifications.reponseId, lien.reponseId) : undefined,
          lien.recommandationId ? eq(notifications.recommandationId, lien.recommandationId) : undefined,
        ),
      )
      .limit(1);
    return Boolean(existe);
  }
}
