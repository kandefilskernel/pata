import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAction, useSession } from '../commun';

const PHRASE = 'SUPPRIMER TOUT PATA LEO';

/** Zone dangereuse : efface toutes les données de Pata Leo, sauf les comptes de l'équipe. */
export function Effacement() {
  const { moi, annoncer } = useSession();
  const agir = useAction();
  const [code, setCode] = useState('');
  const [phrase, setPhrase] = useState('');
  const [envoye, setEnvoye] = useState(false);

  const envoyerCode = async () => {
    if (await agir(() => api('/admin/effacement/code', { methode: 'POST' }), 'Code envoyé par SMS à votre numéro.')) setEnvoye(true);
  };

  const effacer = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Dernière chance : toutes les données de Pata Leo vont être effacées, sans retour possible. Continuer ?')) return;
    const ok = await agir(() => api('/admin/effacement', { methode: 'POST', corps: { phrase, code } }));
    if (ok) {
      annoncer('Toutes les données de Pata Leo ont été effacées.', 'ok');
      location.hash = '#/tableau';
      location.reload();
    }
  };

  if (moi.role !== 'admin') return null;
  return (
    <div className="formulaire encadre">
      <p>
        <strong>Cette action efface tout :</strong> marchés, vendeuses, stocks, demandes, commandes, carnets, tontines, pots, annonces et
        signalements. Seuls les comptes de l’équipe Pata sont gardés, pour que vous puissiez vous reconnecter. Il n’y a aucun retour en
        arrière.
      </p>
      {!envoye ? (
        <button type="button" className="danger" onClick={envoyerCode}>
          Supprimer toutes les données…
        </button>
      ) : (
        <form className="formulaire" onSubmit={effacer}>
          <label>
            Code reçu par SMS
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" pattern="\d{6}" maxLength={6} required autoFocus />
          </label>
          <label>
            Pour confirmer, recopiez : <strong>{PHRASE}</strong>
            <input value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" required />
          </label>
          <button type="submit" className="danger" disabled={phrase.trim() !== PHRASE || code.length !== 6}>
            Effacer définitivement
          </button>
        </form>
      )}
    </div>
  );
}
