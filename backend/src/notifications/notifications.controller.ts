import { Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Database } from '../db/database.js';
import {
  annonces,
  commandesGroupees,
  demandes,
  demandesLogement,
  likelembas,
  notifications,
  prets,
  produits,
  recommandations,
  reponses,
  vendeurs,
  type Vendeur,
} from '../db/schema.js';
import { ReputationService } from '../reputation/reputation.service.js';
import { collegueDto } from '../vendeurs/vendeurs.dto.js';

/** Messages reçus : demandes, réponses « J'en ai », clients envoyés, alertes de pénurie, rappels. */
@Controller('notifications')
export class NotificationsController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly reputation: ReputationService,
  ) {}

  @Get()
  async lister(@CurrentUser() moi: Vendeur) {
    const liste = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.vendeurId, moi.id))
      .orderBy(desc(notifications.creeLe))
      .limit(50);

    // Ce dont parlent les messages, chargé en quelques requêtes groupées (pas une par message).
    const ids = (cle: 'demandeId' | 'reponseId' | 'recommandationId' | 'produitId') =>
      [...new Set(liste.map((n) => n[cle]).filter((v): v is string => Boolean(v)))];
    const recos = ids('recommandationId').length
      ? await this.db.select().from(recommandations).where(inArray(recommandations.id, ids('recommandationId')))
      : [];
    const reps = ids('reponseId').length
      ? await this.db.select().from(reponses).where(inArray(reponses.id, ids('reponseId')))
      : [];
    const idsDemandes = [...new Set([...ids('demandeId'), ...recos.map((r) => r.demandeId).filter((v): v is string => !!v)])];
    const dems = idsDemandes.length ? await this.db.select().from(demandes).where(inArray(demandes.id, idsDemandes)) : [];
    const idsProduits = [...new Set([...ids('produitId'), ...dems.map((d) => d.produitId)])];
    const prods = idsProduits.length ? await this.db.select().from(produits).where(inArray(produits.id, idsProduits)) : [];
    const idsVendeurs = [
      ...new Set([
        ...dems.map((d) => d.vendeurId),
        ...reps.map((r) => r.vendeurId),
        ...recos.flatMap((r) => [r.vendeurSourceId, r.vendeurDestinationId]),
      ]),
    ];
    const vends = idsVendeurs.length ? await this.db.select().from(vendeurs).where(inArray(vendeurs.id, idsVendeurs)) : [];
    const idsCommandes = [...new Set(liste.map((n) => n.commandeId).filter((v): v is string => Boolean(v)))];
    const cmds = idsCommandes.length
      ? await this.db
          .select({ commande: commandesGroupees, produit: produits, grossiste: vendeurs.nom })
          .from(commandesGroupees)
          .innerJoin(produits, eq(produits.id, commandesGroupees.produitId))
          .innerJoin(vendeurs, eq(vendeurs.id, commandesGroupees.grossisteId))
          .where(inArray(commandesGroupees.id, idsCommandes))
      : [];
    const commandeParId = new Map(
      cmds.map((c) => [
        c.commande.id,
        {
          id: c.commande.id,
          statut: c.commande.statut,
          dateLimite: c.commande.dateLimite,
          prixUnitaire: c.commande.prixUnitaire,
          produit: c.produit,
          grossiste: c.grossiste,
        },
      ]),
    );
    const idsPrets = [...new Set(liste.map((n) => n.pretId).filter((v): v is string => Boolean(v)))];
    const prs = idsPrets.length ? await this.db.select().from(prets).where(inArray(prets.id, idsPrets)) : [];
    const idsAutres = prs.flatMap((p) => [p.preteurId, p.emprunteurId]).filter((id) => !idsVendeurs.includes(id));
    if (idsAutres.length) {
      vends.push(...(await this.db.select().from(vendeurs).where(inArray(vendeurs.id, [...new Set(idsAutres)]))));
      idsVendeurs.push(...new Set(idsAutres));
    }
    const reputations = await this.reputation.de(idsVendeurs);

    const parId = <T extends { id: string }>(lignes: T[]) => new Map(lignes.map((l) => [l.id, l]));
    const pretParId = parId(prs);
    const idsLikelembas = [...new Set(liste.map((n) => n.likelembaId).filter((v): v is string => Boolean(v)))];
    const lks = idsLikelembas.length
      ? await this.db.select().from(likelembas).where(inArray(likelembas.id, idsLikelembas))
      : [];
    const likelembaParId = parId(lks);
    const idsAnnonces = [...new Set(liste.map((n) => n.annonceId).filter((v): v is string => Boolean(v)))];
    const anns = idsAnnonces.length
      ? await this.db
          .select({ id: annonces.id, genre: annonces.genre, message: annonces.message })
          .from(annonces)
          .where(inArray(annonces.id, idsAnnonces))
      : [];
    const annonceParId = parId(anns);
    const idsLogement = [...new Set(liste.map((n) => n.demandeLogementId).filter((v): v is string => Boolean(v)))];
    const logements = idsLogement.length
      ? await this.db
          .select({ demande: demandesLogement, auteur: vendeurs })
          .from(demandesLogement)
          .innerJoin(vendeurs, eq(vendeurs.id, demandesLogement.auteurId))
          .where(inArray(demandesLogement.id, idsLogement))
      : [];
    const logementParId = new Map(
      logements.map(({ demande: d, auteur }) => [
        d.id,
        {
          id: d.id,
          quartier: d.quartier,
          budgetMax: d.budgetMax,
          devise: d.devise,
          chambres: d.chambres,
          statut: d.statut,
          auteur: { nom: auteur.nom, telephone: auteur.telephone },
        },
      ]),
    );
    const [recoParId, repParId, demParId, prodParId, vendParId] = [
      parId(recos),
      parId(reps),
      parId(dems),
      parId(prods),
      parId(vends),
    ];
    const collegue = (id: string) => {
      const v = vendParId.get(id);
      return v ? collegueDto(v, reputations.get(id)) : null;
    };
    const demande = (id: string | null) => {
      const d = id ? demParId.get(id) : undefined;
      if (!d) return null;
      return {
        id: d.id,
        statut: d.statut,
        photoArticle: d.photoArticle,
        creeLe: d.creeLe,
        produit: prodParId.get(d.produitId) ?? null,
        auteur: collegue(d.vendeurId),
      };
    };

    const pretNotif = (id: string | null) => {
      const p = id ? pretParId.get(id) : undefined;
      if (!p) return null;
      const jePrete = p.preteurId === moi.id;
      return {
        id: p.id,
        role: jePrete ? 'prete' : 'emprunte',
        collegue: collegue(jePrete ? p.emprunteurId : p.preteurId),
        objet: p.objet,
        valeur: p.valeur,
        echeance: p.echeance,
        statut: p.statut,
      };
    };

    return liste.map((n) => {
      const reco = n.recommandationId ? recoParId.get(n.recommandationId) : undefined;
      const rep = n.reponseId ? repParId.get(n.reponseId) : undefined;
      return {
        id: n.id,
        type: n.type,
        lue: n.lue,
        creeLe: n.creeLe,
        detail: n.detail,
        demande: demande(n.demandeId ?? reco?.demandeId ?? null),
        reponse: rep ? { disponible: rep.disponible, vendeur: collegue(rep.vendeurId) } : null,
        recommandation: reco
          ? {
              id: reco.id,
              role: reco.vendeurSourceId === moi.id ? 'donne' : 'recu',
              collegue: collegue(reco.vendeurSourceId === moi.id ? reco.vendeurDestinationId : reco.vendeurSourceId),
              confirmee: reco.confirmee,
              prime: reco.prime,
            }
          : null,
        produit: n.produitId ? (prodParId.get(n.produitId) ?? null) : null,
        commande: n.commandeId ? (commandeParId.get(n.commandeId) ?? null) : null,
        pret: pretNotif(n.pretId),
        annonce: n.annonceId ? (annonceParId.get(n.annonceId) ?? null) : null,
        demandeLogement: n.demandeLogementId ? (logementParId.get(n.demandeLogementId) ?? null) : null,
        likelemba: (() => {
          const l = n.likelembaId ? likelembaParId.get(n.likelembaId) : undefined;
          return l ? { id: l.id, nom: l.nom, montant: l.montant, frequence: l.frequence } : null;
        })(),
      };
    });
  }

  /**
   * Clients qu'un collègue vient de m'envoyer (moins de 10 minutes, message pas encore lu, vente pas
   * encore confirmée). L'application le demande toutes les 15 secondes pour faire vibrer le téléphone :
   * la réponse reste minuscule (la data coûte cher), le plus souvent une liste vide.
   */
  @Get('clients-envoyes')
  async clientsEnvoyes(@CurrentUser() moi: Vendeur) {
    const source = alias(vendeurs, 'source');
    const lignes = await this.db
      .select({ id: notifications.id, nom: source.nom, emplacement: source.emplacement, produit: produits.nom })
      .from(notifications)
      .innerJoin(recommandations, eq(recommandations.id, notifications.recommandationId))
      .innerJoin(source, eq(source.id, recommandations.vendeurSourceId))
      .leftJoin(demandes, eq(demandes.id, recommandations.demandeId))
      .leftJoin(produits, eq(produits.id, demandes.produitId))
      .where(
        and(
          eq(notifications.vendeurId, moi.id),
          eq(notifications.type, 'recommandation'),
          eq(notifications.lue, false),
          isNull(recommandations.confirmee),
          gt(notifications.creeLe, sql`now() - interval '10 minutes'`),
        ),
      )
      .orderBy(desc(notifications.creeLe))
      .limit(5);
    return lignes;
  }

  @Post(':id/lue')
  @HttpCode(204)
  async marquerLue(@CurrentUser() moi: Vendeur, @Param('id', { schema: z.uuid() }) id: string) {
    const [ligne] = await this.db
      .update(notifications)
      .set({ lue: true })
      .where(and(eq(notifications.id, id), eq(notifications.vendeurId, moi.id)))
      .returning({ id: notifications.id });
    if (!ligne) throw new NotFoundException('Notification introuvable');
  }
}
