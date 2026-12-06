import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { demandes, stocks, vendeurs } from '../db/schema.js';
import { FichiersService } from '../fichiers/fichiers.service.js';

type Executeur = Pick<Database, 'update' | 'execute'>;

/** Retrait des photos par la modération : la photo disparaît de l'app, et du disque quand plus rien ne la montre. */
@Injectable()
export class PhotosService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly fichiers: FichiersService,
  ) {}

  /** Retire cette photo partout où elle sert (stock, demande, étal) ; renvoie le nombre d'endroits. */
  async retirerPartout(url: string, executeur: Executeur = this.db): Promise<number> {
    // L'une après l'autre : dans une transaction, une seule connexion sert toutes les requêtes.
    const s = await executeur.update(stocks).set({ photo: null }).where(eq(stocks.photo, url)).returning({ id: stocks.id });
    const d = await executeur
      .update(demandes)
      .set({ photoArticle: null })
      .where(eq(demandes.photoArticle, url))
      .returning({ id: demandes.id });
    const v = await executeur.update(vendeurs).set({ photoEtal: null }).where(eq(vendeurs.photoEtal, url)).returning({ id: vendeurs.id });
    return s.length + d.length + v.length;
  }

  /** À appeler après la transaction : efface le fichier s'il n'est plus utilisé nulle part. */
  async effacerSiOrpheline(url: string): Promise<void> {
    const resultat = (await this.db.execute(sql`
      select (exists (select 1 from stocks where photo = ${url})
           or exists (select 1 from demandes where photo_article = ${url})
           or exists (select 1 from vendeurs where photo_etal = ${url})) as utilisee`)) as unknown as {
      rows: { utilisee: boolean }[];
    };
    if (!resultat.rows[0]?.utilisee) await this.fichiers.supprimerPhoto(url);
  }
}
