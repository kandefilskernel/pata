import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';

/** Taille maximale d'une photo : l'application la compresse avant l'envoi (data limitée). */
export const TAILLE_MAX_PHOTO = 2 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Photos de l'étal et de l'article, sur le disque du serveur pour le MVP.
 * En production : stockage de fichiers de l'hébergeur (architecture, section 3).
 */
@Injectable()
export class FichiersService {
  private readonly dossier: string;

  constructor(config: ConfigService<Env, true>) {
    this.dossier = resolve(config.get('UPLOAD_DIR', { infer: true }));
  }

  get dossierPublic(): string {
    return this.dossier;
  }

  /** Enregistre une photo et renvoie son chemin public (/fichiers/…). */
  async enregistrerPhoto(fichier: Express.Multer.File | undefined): Promise<string> {
    if (!fichier) throw new BadRequestException('Photo manquante (champ « photo »)');
    const extension = EXTENSIONS[fichier.mimetype];
    if (!extension || !correspondAuType(fichier.buffer, fichier.mimetype)) {
      throw new BadRequestException('La photo doit être en JPEG, PNG ou WebP');
    }
    if (fichier.size > TAILLE_MAX_PHOTO) throw new BadRequestException('Photo trop lourde (2 Mo maximum)');

    await mkdir(this.dossier, { recursive: true });
    const nom = `${randomUUID()}.${extension}`;
    await writeFile(join(this.dossier, nom), fichier.buffer);
    return `/fichiers/${nom}`;
  }

  /** Efface du disque une photo retirée par la modération. Seulement un fichier de notre dossier. */
  async supprimerPhoto(chemin: string): Promise<void> {
    if (!chemin.startsWith('/fichiers/')) return;
    const nom = basename(chemin);
    if (!/^[\w-]+\.(jpg|png|webp)$/.test(nom)) return;
    try {
      await unlink(join(this.dossier, nom));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

/** Vérifie la signature du fichier : le type annoncé par le client ne suffit pas. */
function correspondAuType(buffer: Buffer, type: string): boolean {
  if (type === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (type === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'image/webp') return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP';
  return false;
}
