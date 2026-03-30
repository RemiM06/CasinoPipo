/**
 * PokerArbitre.js
 * ---------------
 * Moteur de règles Texas Hold'em (1v1 : Joueur vs PNJ).
 * Responsabilité : UNIQUEMENT les règles et les états de jeu.
 *
 * Ce module ne prend AUCUNE décision stratégique.
 * Il valide les actions, fait avancer la partie et désigne le gagnant.
 *
 * Dépendance : pokersolver (évaluation des mains 5-7 cartes)
 *
 * Séparation stricte :
 *   PokerArbitre  → "Que s'est-il passé ?" (règles, scores, états)
 *   PokerIA       → "Que dois-je faire ?"  (stratégie de mise)
 *
 * Format des cartes pokersolver :
 *   Rangs  : 2 3 4 5 6 7 8 9 T J Q K A
 *   Couleurs : s(pique) h(cœur) d(carreau) c(trèfle)
 *   Ex : 'As' = As de pique, 'Td' = 10 de carreau
 *
 * Phases de jeu :
 *   ATTENTE → DISTRIBUTION → PRE_FLOP → FLOP → TURN → RIVER → SHOWDOWN → FIN
 */

import pokersolverPkg from 'pokersolver';
const { Hand } = pokersolverPkg;

// ================================================================
// CONSTANTES
// ================================================================

// Rangs utilisés dans le paquet (T = 10)
const RANGS   = ['2','3','4','5','6','7','8','9','T','J','Q','K','A'];
const COULEURS = ['s','h','d','c'];

// Force normalisée d'une main évaluée par pokersolver (rank 1-9 → 0.0-1.0)
// Hand.rank : 1=Paire haute, 2=Paire, 3=Deux paires ... 9=Quinte flush royale
const FORCE_PAR_RANK = {
  1: 0.08,  // Carte haute
  2: 0.22,  // Paire
  3: 0.38,  // Deux paires
  4: 0.52,  // Brelan
  5: 0.63,  // Quinte
  6: 0.72,  // Couleur
  7: 0.83,  // Full
  8: 0.93,  // Carré
  9: 1.00,  // Quinte flush (+ royale)
};

// Valeur numérique des rangs pour calculs heuristiques pré-flop
const VALEUR_RANG = {
  '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,
  'T':10,'J':11,'Q':12,'K':13,'A':14
};

// ================================================================
// CLASSE PRINCIPALE
// ================================================================

export class PokerArbitre {

  /**
   * @param {number} stackJoueur  Jetons de départ du joueur humain
   * @param {number} stackPNJ     Jetons de départ du PNJ
   */
  constructor(stackJoueur = 1000, stackPNJ = 1000) {
    // Stacks
    this.stacks = {
      joueur : stackJoueur,
      pnj    : stackPNJ,
    };

    // Blindes
    this.petiteBlinde = 5;
    this.grosseBlinde = 10;

    // État courant de la manche
    this._reinitialiserManche();
  }

  // ================================================================
  // INITIALISATION D'UNE MANCHE
  // ================================================================

  /**
   * Remet à zéro toutes les variables de manche.
   * Appelé en début de chaque nouvelle partie.
   */
  _reinitialiserManche() {
    this.paquet              = [];
    this.mainJoueur          = [];   // [carte1, carte2]
    this.mainPNJ             = [];   // [carte1, carte2]
    this.cartesCommunautaires = [];  // 0→3→4→5 cartes
    this.pot                 = 0;
    this.miseEnCours         = 0;   // montant à suivre
    this.misesRond           = { joueur: 0, pnj: 0 };  // mises du rond courant
    this.phase               = 'ATTENTE';
    this.gagnant             = null; // 'joueur' | 'pnj' | 'egalite'
    this.descriptionFin      = '';
    this.historique          = [];   // log des actions pour la console
  }

  // ================================================================
  // GESTION DU PAQUET
  // ================================================================

  /** Crée les 52 cartes et mélange le paquet. */
  _creerEtMelangerPaquet() {
    const paquet = [];
    for (const rang of RANGS) {
      for (const couleur of COULEURS) {
        paquet.push(`${rang}${couleur}`);
      }
    }
    // Algorithme Fisher-Yates
    for (let i = paquet.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [paquet[i], paquet[j]] = [paquet[j], paquet[i]];
    }
    return paquet;
  }

  /** Pioche `n` cartes du dessus du paquet. */
  _piocher(n) {
    if (this.paquet.length < n) throw new Error('[PokerArbitre] Paquet épuisé !');
    return this.paquet.splice(0, n);
  }

  // ================================================================
  // DÉMARRAGE D'UNE MANCHE
  // ================================================================

  /**
   * Démarre une nouvelle manche :
   *  - mélange le paquet
   *  - distribue 2 cartes à chaque joueur
   *  - prélève les blindes
   *  - passe en phase PRE_FLOP
   *
   * Convention 1v1 : le joueur poste la petite blinde, le PNJ la grosse.
   * (Alternance à prévoir dans une version future.)
   *
   * @returns {Object} État initial de la manche (pour la console)
   */
  demarrerManche() {
    this._reinitialiserManche();
    this.paquet = this._creerEtMelangerPaquet();

    // Distribution des cartes
    this.mainJoueur = this._piocher(2);
    this.mainPNJ    = this._piocher(2);

    // Prélèvement des blindes
    this._preleverBlinde('joueur', this.petiteBlinde);
    this._preleverBlinde('pnj',    this.grosseBlinde);

    // La mise en cours = grosse blinde (le joueur doit au moins suivre)
    this.miseEnCours = this.grosseBlinde;

    this.phase = 'PRE_FLOP';
    this._log(`--- Nouvelle manche | Pot : ${this.pot} ---`);
    this._log(`Joueur : [${this.mainJoueur}]  (stack: ${this.stacks.joueur})`);
    this._log(`PNJ    : [??]             (stack: ${this.stacks.pnj})`);

    return this.getEtatPublic();
  }

  /** Prélève la blinde d'un joueur et l'ajoute au pot. */
  _preleverBlinde(qui, montant) {
    const effectif = Math.min(montant, this.stacks[qui]);
    this.stacks[qui]       -= effectif;
    this.pot               += effectif;
    this.misesRond[qui]    += effectif;
    this._log(`${qui} poste ${effectif} (blinde)`);
  }

  // ================================================================
  // GESTION DES ACTIONS (fold / call / raise)
  // ================================================================

  /**
   * Applique l'action d'un joueur dans le rond courant.
   *
   * @param {'joueur'|'pnj'} qui     Qui agit
   * @param {'se_coucher'|'suivre'|'relancer'} action
   * @returns {Object} État mis à jour
   */
  appliquerAction(qui, action) {
    const adversaire = qui === 'joueur' ? 'pnj' : 'joueur';

    switch (action) {
      case 'se_coucher':
        this._log(`${qui} se couche.`);
        this.gagnant        = adversaire;
        this.descriptionFin = `${qui} s'est couché`;
        this.phase          = 'FIN';
        // L'adversaire remporte le pot
        this.stacks[adversaire] += this.pot;
        this._log(`→ ${adversaire} remporte le pot de ${this.pot} jetons.`);
        break;

      case 'suivre': {
        // Compléter jusqu'à la mise en cours
        const complement = this.miseEnCours - this.misesRond[qui];
        const effectif   = Math.min(complement, this.stacks[qui]);
        this.stacks[qui]    -= effectif;
        this.pot            += effectif;
        this.misesRond[qui] += effectif;
        this._log(`${qui} suit (${effectif} jetons) | Pot : ${this.pot}`);
        break;
      }

      case 'relancer': {
        // Compléter la mise ET ajouter 2× la grosse blinde
        const complement  = this.miseEnCours - this.misesRond[qui];
        const relance     = this.grosseBlinde * 2;
        const total       = complement + relance;
        const effectif    = Math.min(total, this.stacks[qui]);
        this.stacks[qui]    -= effectif;
        this.pot            += effectif;
        this.misesRond[qui] += effectif;
        // La nouvelle mise à suivre augmente
        this.miseEnCours    = this.misesRond[qui];
        this._log(`${qui} relance (${effectif} jetons) | Mise à suivre : ${this.miseEnCours} | Pot : ${this.pot}`);
        break;
      }

      default:
        throw new Error(`[PokerArbitre] Action inconnue : ${action}`);
    }

    return this.getEtatPublic();
  }

  // ================================================================
  // AVANCEMENT DES PHASES
  // ================================================================

  /**
   * Passe à la phase suivante et distribue les cartes communautaires.
   * À appeler quand le rond d'enchères est terminé.
   *
   * @returns {Object} État mis à jour
   */
  passerPhase() {
    if (this.phase === 'FIN') return this.getEtatPublic();

    // Remise à zéro des mises du rond pour la prochaine phase
    this.misesRond    = { joueur: 0, pnj: 0 };
    this.miseEnCours  = 0;

    switch (this.phase) {
      case 'PRE_FLOP':
        // Distribution du Flop (3 cartes communautaires)
        this.cartesCommunautaires = this._piocher(3);
        this.phase = 'FLOP';
        this._log(`\n[FLOP] Cartes communes : [${this.cartesCommunautaires}]`);
        break;

      case 'FLOP':
        // Distribution du Turn (1 carte)
        this.cartesCommunautaires.push(...this._piocher(1));
        this.phase = 'TURN';
        this._log(`\n[TURN] Cartes communes : [${this.cartesCommunautaires}]`);
        break;

      case 'TURN':
        // Distribution de la River (1 carte)
        this.cartesCommunautaires.push(...this._piocher(1));
        this.phase = 'RIVER';
        this._log(`\n[RIVER] Cartes communes : [${this.cartesCommunautaires}]`);
        break;

      case 'RIVER':
        // Passage au showdown
        this.phase = 'SHOWDOWN';
        this._resoudreShowdown();
        break;

      default:
        this._log(`[PokerArbitre] Phase inattendue dans passerPhase() : ${this.phase}`);
    }

    return this.getEtatPublic();
  }

  // ================================================================
  // SHOWDOWN — pokersolver détermine le gagnant
  // ================================================================

  /**
   * Évalue les meilleures mains des deux joueurs et désigne le gagnant.
   * Utilise pokersolver : Hand.solve() + Hand.winners().
   */
  _resoudreShowdown() {
    this._log('\n--- SHOWDOWN ---');
    this._log(`Joueur : [${this.mainJoueur}]`);
    this._log(`PNJ    : [${this.mainPNJ}]`);
    this._log(`Table  : [${this.cartesCommunautaires}]`);

    // pokersolver évalue la meilleure main 5 parmi N cartes
    const toutesCartesJoueur = [...this.mainJoueur, ...this.cartesCommunautaires];
    const toutesCartesPNJ    = [...this.mainPNJ,    ...this.cartesCommunautaires];

    const mainEvalJoueur = Hand.solve(toutesCartesJoueur);
    const mainEvalPNJ    = Hand.solve(toutesCartesPNJ);

    this._log(`Main joueur : ${mainEvalJoueur.name}`);
    this._log(`Main PNJ   : ${mainEvalPNJ.name}`);

    // Hand.winners() retourne un tableau des mains gagnantes
    const gagnants = Hand.winners([mainEvalJoueur, mainEvalPNJ]);

    if (gagnants.length === 2) {
      // Égalité exacte : partage du pot
      this.gagnant        = 'egalite';
      this.descriptionFin = 'Égalité — pot partagé';
      const moitie = Math.floor(this.pot / 2);
      this.stacks.joueur += moitie;
      this.stacks.pnj    += (this.pot - moitie);
      this._log(`Égalité ! Pot partagé (${moitie} / ${this.pot - moitie})`);
    } else {
      const mainGagnante = gagnants[0];
      // On identifie qui possède cette main en comparant les cartes
      if (mainGagnante === mainEvalJoueur) {
        this.gagnant = 'joueur';
      } else {
        this.gagnant = 'pnj';
      }
      this.descriptionFin = `${this.gagnant} gagne avec ${mainGagnante.name}`;
      this.stacks[this.gagnant] += this.pot;
      this._log(`→ ${this.gagnant.toUpperCase()} gagne le pot de ${this.pot} avec : ${mainGagnante.name}`);
    }

    this.phase = 'FIN';
  }

  // ================================================================
  // ÉVALUATION DE LA FORCE D'UNE MAIN (pour l'IA)
  // ================================================================

  /**
   * Calcule la force normalisée (0-1) de la main d'un joueur
   * à la phase courante.
   *
   * Pré-flop : heuristique sur les 2 cartes en main.
   * Flop/Turn/River : évaluation pokersolver réelle.
   *
   * @param {'joueur'|'pnj'} qui
   * @returns {number} Force entre 0.0 et 1.0
   */
  evaluerForce(qui) {
    const main = qui === 'joueur' ? this.mainJoueur : this.mainPNJ;

    if (this.cartesCommunautaires.length < 3) {
      // PRE_FLOP : pas assez de cartes pour pokersolver → heuristique
      return this._forcePreFlop(main);
    }

    // FLOP / TURN / RIVER : pokersolver évalue la vraie main
    try {
      const toutesCartes = [...main, ...this.cartesCommunautaires];
      const mainEval     = Hand.solve(toutesCartes);
      return FORCE_PAR_RANK[mainEval.rank] ?? 0.1;
    } catch {
      return 0.1;
    }
  }

  /**
   * Heuristique pré-flop : évalue la force des 2 cartes en main.
   * Score basé sur : valeur des rangs, paire, cartes hautes, connexion.
   *
   * @param {string[]} cartes  Ex : ['As', 'Kh']
   * @returns {number} Force entre 0.0 et 1.0
   */
  _forcePreFlop(cartes) {
    const [c1, c2]  = cartes;
    const rang1     = c1.slice(0, -1);    // Ex : 'A', 'K', 'T'
    const rang2     = c2.slice(0, -1);
    const couleur1  = c1.slice(-1);
    const couleur2  = c2.slice(-1);
    const val1      = VALEUR_RANG[rang1] ?? 2;
    const val2      = VALEUR_RANG[rang2] ?? 2;
    const suited    = couleur1 === couleur2;

    let score = 0;

    if (rang1 === rang2) {
      // Paire en main : très forte
      score = 0.5 + (val1 - 2) / 12 * 0.45; // AA=0.95, 22=0.50
    } else {
      // Score de base : somme des valeurs normalisée
      const somme = (val1 + val2 - 4) / (28 - 4); // [4,28] → [0,1]
      score = somme * 0.75;
      // Bonus suited
      if (suited) score += 0.07;
      // Bonus si les deux cartes sont hautes (T+)
      if (val1 >= 10 && val2 >= 10) score += 0.08;
    }

    return Math.min(1, Math.max(0, score));
  }

  // ================================================================
  // CONTEXTE POUR L'IA (features normalisées)
  // ================================================================

  /**
   * Retourne un vecteur de features normalisées [0-1] pour l'IA TF.js.
   * Ce contexte représente la "vision" du PNJ à l'instant t.
   *
   * Features :
   *   [0] forceMain     — Force de la main actuelle (heuristique ou pokersolver)
   *   [1] potOdds       — Ratio mise_a_suivre / (pot + mise_a_suivre)
   *   [2] stackRatio    — Stack PNJ / (stack PNJ + pot)
   *   [3] phase         — 0=préflop, 0.33=flop, 0.66=turn, 1=river
   *   [4] agressivite   — Mise relative de l'adversaire (pression reçue)
   *
   * @returns {number[]} Vecteur de 5 features
   */
  getContexteIA() {
    const PHASES_NORM = { PRE_FLOP: 0, FLOP: 0.33, TURN: 0.66, RIVER: 1 };

    const forceMain   = this.evaluerForce('pnj');
    const miseASuivre = Math.max(0, this.miseEnCours - this.misesRond.pnj);
    const potOdds     = this.pot > 0
      ? miseASuivre / (this.pot + miseASuivre)
      : 0;
    const stackRatio  = (this.stacks.pnj + this.pot) > 0
      ? this.stacks.pnj / (this.stacks.pnj + this.pot)
      : 0.5;
    const phaseNorm   = PHASES_NORM[this.phase] ?? 0;
    const agressivite = this.stacks.joueur > 0
      ? Math.min(1, this.misesRond.joueur / this.grosseBlinde / 5)
      : 0;

    return [forceMain, potOdds, stackRatio, phaseNorm, agressivite];
  }

  // ================================================================
  // ÉTAT PUBLIC (lecture externe)
  // ================================================================

  /**
   * Retourne un snapshot de l'état de jeu (sans cartes cachées du PNJ).
   * Utilisé pour afficher l'état en console et alimenter l'UI future.
   */
  getEtatPublic() {
    return {
      phase               : this.phase,
      pot                 : this.pot,
      miseEnCours         : this.miseEnCours,
      cartesCommunautaires: [...this.cartesCommunautaires],
      mainJoueur          : [...this.mainJoueur],
      // mainPNJ masquée sauf au showdown ou fin
      mainPNJ             : (this.phase === 'SHOWDOWN' || this.phase === 'FIN')
                              ? [...this.mainPNJ]
                              : ['??','??'],
      stacks              : { ...this.stacks },
      gagnant             : this.gagnant,
      descriptionFin      : this.descriptionFin,
    };
  }

  /** Retourne tout le log de la manche. */
  getHistorique() { return [...this.historique]; }

  // ================================================================
  // UTILITAIRE
  // ================================================================

  /** Ajoute une ligne au log interne ET l'affiche en console. */
  _log(msg) {
    this.historique.push(msg);
    console.log(msg);
  }
}