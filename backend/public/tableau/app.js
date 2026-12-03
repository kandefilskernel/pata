// Page d'administration et tableaux de bord de Pata.
// Tout texte venant du serveur est inséré avec textContent : jamais interprété comme du HTML.
'use strict';

const etat = { jeton: sessionStorage.getItem('pata-jeton'), moi: null, telephone: '' };
const $ = (id) => document.getElementById(id);

// --- Appels au serveur -------------------------------------------------------

async function api(chemin, { methode = 'GET', corps } = {}) {
  const reponse = await fetch(chemin, {
    method: methode,
    headers: {
      ...(corps ? { 'content-type': 'application/json' } : {}),
      ...(etat.jeton ? { authorization: `Bearer ${etat.jeton}` } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (reponse.status === 401 && etat.jeton) deconnecter();
  const texte = await reponse.text();
  const donnees = texte ? JSON.parse(texte) : null;
  if (!reponse.ok) {
    const message = donnees && donnees.message;
    throw new Error(Array.isArray(message) ? message.join(', ') : message || 'Un problème est survenu.');
  }
  return donnees;
}

function annoncer(message) {
  const zone = $('message');
  zone.textContent = message;
  zone.hidden = !message;
}

async function essayer(action) {
  annoncer('');
  try {
    await action();
  } catch (erreur) {
    annoncer(erreur.message);
  }
}

// --- Petits outils d'affichage (texte seulement) ------------------------------

function el(balise, attributs = {}, ...enfants) {
  const noeud = document.createElement(balise);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (cle === 'class') noeud.className = valeur;
    else if (cle.startsWith('on')) noeud.addEventListener(cle.slice(2), valeur);
    else noeud.setAttribute(cle, valeur);
  }
  for (const enfant of enfants) noeud.append(enfant instanceof Node ? enfant : document.createTextNode(enfant ?? ''));
  return noeud;
}

function remplirTableau(table, lignes) {
  table.querySelector('tbody').replaceChildren(...lignes);
}

const nombre = (n) => (n === null || n === undefined ? '—' : String(n).replace('.', ','));

// --- Connexion ----------------------------------------------------------------

$('form-telephone').addEventListener('submit', (e) => {
  e.preventDefault();
  essayer(async () => {
    etat.telephone = $('telephone').value;
    await api('/auth/code', { methode: 'POST', corps: { telephone: etat.telephone } });
    $('form-telephone').hidden = true;
    $('form-code').hidden = false;
    $('code').focus();
  });
});

$('form-code').addEventListener('submit', (e) => {
  e.preventDefault();
  essayer(async () => {
    const reponse = await api('/auth/verifier', {
      methode: 'POST',
      corps: { telephone: etat.telephone, code: $('code').value.trim() },
    });
    etat.jeton = reponse.accessToken;
    sessionStorage.setItem('pata-jeton', etat.jeton);
    await demarrer();
  });
});

function deconnecter() {
  etat.jeton = null;
  etat.moi = null;
  sessionStorage.removeItem('pata-jeton');
  location.reload();
}
$('deconnexion').addEventListener('click', deconnecter);

async function demarrer() {
  try {
    etat.moi = await api('/admin/moi');
  } catch (erreur) {
    annoncer(erreur.message === 'Accès réservé' ? "Ce compte n'a pas accès au tableau de bord." : erreur.message);
    sessionStorage.removeItem('pata-jeton');
    etat.jeton = null;
    return;
  }
  $('connexion').hidden = true;
  $('onglets').hidden = false;
  for (const bouton of document.querySelectorAll('[data-admin]')) bouton.hidden = etat.moi.role !== 'admin';
  await chargerMarches();
  ouvrir('tableau');
}

// --- Onglets ------------------------------------------------------------------

const chargeurs = {
  tableau: chargerTableau,
  marches: chargerMarches,
  categories: chargerCategories,
  moderation: chargerVendeurs,
};

function ouvrir(onglet) {
  for (const bouton of document.querySelectorAll('[data-onglet]')) {
    bouton.setAttribute('aria-pressed', String(bouton.dataset.onglet === onglet));
  }
  for (const id of Object.keys(chargeurs)) $(id).hidden = id !== onglet;
  essayer(chargeurs[onglet]);
}
for (const bouton of document.querySelectorAll('[data-onglet]')) {
  bouton.addEventListener('click', () => ouvrir(bouton.dataset.onglet));
}

// --- Tableau de bord ------------------------------------------------------------

const INDICATEURS = [
  ['vendeursInscrits', 'vendeurs inscrits'],
  ['vendeursActifsSemaine', 'vendeurs actifs cette semaine'],
  ['reseauActif', 'réseau activé'],
  ['partStocksAJour', '% des stocks mis à jour aujourd’hui', '%'],
  ['demandes', 'demandes lancées'],
  ['partDemandesSatisfaites', '% de demandes satisfaites', '%'],
  ['reponsesOui', 'réponses « J’en ai »'],
  ['ventesSauvees', 'ventes sauvées (dépannages confirmés)'],
  ['noteMoyenne', 'note moyenne sur 5'],
  ['commandesGroupees', 'commandes groupées'],
];

async function chargerTableau() {
  const marcheId = $('choix-marche').value;
  if (!marcheId) return annoncer('Aucun marché pour le moment.');
  const jours = $('choix-jours').value;
  const t = await api(`/admin/tableau?marcheId=${encodeURIComponent(marcheId)}&jours=${encodeURIComponent(jours)}`);

  $('indicateurs').replaceChildren(
    ...INDICATEURS.map(([cle, libelle, suffixe = '']) => {
      const valeur = t.indicateurs[cle];
      return el('div', { class: 'carte' },
        el('div', { class: 'valeur' }, valeur === null || valeur === undefined ? '—' : `${nombre(valeur)}${suffixe}`),
        el('div', { class: 'libelle' }, libelle));
    }),
  );

  const max = Math.max(1, ...t.parJour.map((j) => j.demandes));
  $('par-jour').replaceChildren(
    ...t.parJour.map((j) => el('div', { style: `height:${(j.demandes / max) * 100}%`, title: `${j.jour} : ${j.demandes} demande(s)` })),
  );

  remplirTableau($('produits-demandes'), t.produitsDemandes.length
    ? t.produitsDemandes.map((p) => el('tr', {}, el('td', {}, p.produit), el('td', { class: 'nombre' }, String(p.demandes)), el('td', { class: 'nombre' }, String(p.satisfaites))))
    : [el('tr', {}, el('td', { colspan: '3' }, 'Aucune demande sur la période.'))]);

  remplirTableau($('ruptures'), t.ruptures.length
    ? t.ruptures.map((r) => el('tr', {}, el('td', {}, r.produit), el('td', { class: 'nombre' }, String(r.fini)), el('td', { class: 'nombre' }, String(r.peu)), el('td', { class: 'nombre' }, String(r.jEnAi))))
    : [el('tr', {}, el('td', { colspan: '4' }, 'Aucune rupture signalée.'))]);
}
$('choix-marche').addEventListener('change', () => essayer(chargerTableau));
$('choix-jours').addEventListener('change', () => essayer(chargerTableau));

// --- Marchés ------------------------------------------------------------------

async function chargerMarches() {
  const marches = await api('/admin/marches');
  const choisi = $('choix-marche').value || etat.moi?.marcheId;
  $('choix-marche').replaceChildren(...marches.map((m) => el('option', { value: m.id }, `${m.nom} · ${m.ville}`)));
  if (choisi && marches.some((m) => m.id === choisi)) $('choix-marche').value = choisi;
  remplirTableau($('liste-marches'), marches.map((m) =>
    el('tr', {}, el('td', {}, m.nom), el('td', {}, m.ville), el('td', {}, m.zone ?? ''), el('td', { class: 'nombre' }, String(m.vendeurs)))));
}

$('form-marche').addEventListener('submit', (e) => {
  e.preventDefault();
  const donnees = Object.fromEntries(new FormData(e.target));
  essayer(async () => {
    await api('/admin/marches', { methode: 'POST', corps: { nom: donnees.nom, ville: donnees.ville, zone: donnees.zone || null } });
    e.target.reset();
    await chargerMarches();
    annoncer('Marché ajouté.');
  });
});

// --- Catégories -----------------------------------------------------------------

async function chargerCategories() {
  const categories = await api('/categories');
  $('liste-categories').replaceChildren(...categories.map((c) =>
    el('li', {}, c.nom, el('button', {
      type: 'button',
      class: 'danger',
      'aria-label': `Retirer ${c.nom}`,
      onclick: () => essayer(async () => {
        await api(`/admin/categories/${c.id}`, { methode: 'DELETE' });
        await chargerCategories();
      }),
    }, 'Retirer'))));
}

$('form-categorie').addEventListener('submit', (e) => {
  e.preventDefault();
  const nom = new FormData(e.target).get('nom');
  essayer(async () => {
    await api('/admin/categories', { methode: 'POST', corps: { nom } });
    e.target.reset();
    await chargerCategories();
  });
});

// --- Modération (section 9.4 et section 11) ----------------------------------------

const ROLES = { vendeur: 'Vendeur', grossiste: 'Grossiste', comite: 'Comité de marché', admin: 'Équipe Pata' };

async function chargerVendeurs() {
  const donnees = new FormData($('form-recherche'));
  const parametres = new URLSearchParams();
  if (donnees.get('q')) parametres.set('q', donnees.get('q'));
  if (donnees.get('aExaminer')) parametres.set('aExaminer', 'true');
  const vendeurs = await api(`/admin/vendeurs?${parametres}`);

  remplirTableau($('liste-vendeurs'), vendeurs.length ? vendeurs.map((v) => {
    const choixRole = el('select', {
      'aria-label': `Rôle de ${v.nom ?? v.telephone}`,
      onchange: (e) => essayer(async () => {
        await api(`/admin/vendeurs/${v.id}`, { methode: 'PATCH', corps: { role: e.target.value } });
        annoncer('Rôle modifié.');
      }),
    }, ...Object.entries(ROLES).map(([valeur, libelle]) => el('option', { value: valeur }, libelle)));
    choixRole.value = v.role;

    const bouton = el('button', {
      type: 'button',
      class: v.suspendu ? 'secondaire' : 'danger',
      onclick: () => essayer(async () => {
        if (!v.suspendu && !confirm(`Suspendre le compte de ${v.nom ?? v.telephone} ? Il ne pourra plus se connecter.`)) return;
        await api(`/admin/vendeurs/${v.id}`, { methode: 'PATCH', corps: { suspendu: !v.suspendu } });
        await chargerVendeurs();
      }),
    }, v.suspendu ? 'Réactiver' : 'Suspendre');

    return el('tr', { class: v.aExaminer ? 'a-examiner' : '' },
      el('td', {}, el('strong', {}, v.nom ?? '(sans nom)'), el('br'), v.telephone),
      el('td', {}, v.marche ?? ''),
      el('td', { class: 'nombre' }, v.moyenne === null ? '—' : `${nombre(v.moyenne)} (${v.nombreNotes})`),
      el('td', { class: 'nombre' }, String(v.mauvaisesNotes)),
      el('td', {}, choixRole),
      el('td', {}, v.suspendu ? 'Suspendu ' : 'Actif ', bouton));
  }) : [el('tr', {}, el('td', { colspan: '6' }, 'Aucun vendeur trouvé.'))]);
}

$('form-recherche').addEventListener('submit', (e) => {
  e.preventDefault();
  essayer(chargerVendeurs);
});

// --- Démarrage ----------------------------------------------------------------

if (etat.jeton) demarrer();
