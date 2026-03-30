/**
 * PokerIA.js
 * ----------
 * Cerveau stratégique du PNJ au Poker via TensorFlow.js.
 * Responsabilité : UNIQUEMENT la stratégie de mise.
 *
 * Ce module ne connaît PAS les règles du poker (c'est le rôle de PokerArbitre).
 * Il reçoit un vecteur de features numériques et retourne une action.
 *
 * Architecture du réseau (API séquentielle TF.js) :
 *   Entrée  : 5 features normalisées [0-1]
 *   Couche 1: Dense(16, relu)
 *   Couche 2: Dense(8,  relu)
 *   Sortie  : Dense(3, softmax) → [P(se_coucher), P(suivre), P(relancer)]
 *
 * Features d'entrée (fournies par PokerArbitre.getContexteIA()) :
 *   [0] forceMain    — Force de la main (0=poubelle, 1=carré d'as)
 *   [1] potOdds      — Ratio mise / pot (0=gratuit, 1=all-in requis)
 *   [2] stackRatio   — Part du stack dans le total (0=à court, 1=dominant)
 *   [3] phase        — Phase de jeu (0=préflop … 1=river)
 *   [4] agressivite  — Pression de l'adversaire (0=passif, 1=très agressif)
 *
 * Contraintes cours :
 *   ✓ tf.tidy()    — autour de chaque inférence (libère tenseurs intermédiaires)
 *   ✓ tf.dispose() — sur le tenseur de résultat après lecture
 *   ✓ API séquentielle tf.sequential()
 */

import * as tf from '@tensorflow/tfjs';

// ================================================================
// LABELS D'ACTIONS
// ================================================================

const ACTIONS = ['se_coucher', 'suivre', 'relancer'];

// ================================================================
// DONNÉES D'ENTRAÎNEMENT
// ================================================================

/**
 * Jeu de données synthétique basé sur la stratégie poker de base.
 * Chaque exemple : { entree: [5 features], sortie: [3 one-hot] }
 *
 * Logique encodée :
 *   • Main forte (>0.7) + petites pot odds → relancer
 *   • Main forte + pot odds élevées       → suivre
 *   • Main faible (<0.3) + pot odds élevées → se coucher
 *   • Main faible + gratuit / petite mise → suivre (pot odds)
 *   • Stackratio faible + main moyenne    → suivre (prudemment)
 *   • River + main forte                  → relancer fort
 *
 * [forceMain, potOdds, stackRatio, phase, agressivite]
 */
const DONNEES_ENTRAINEMENT = [
  // ---- Main très forte → relancer --------------------------------
  { e: [0.95, 0.10, 0.80, 0.00, 0.20], s: [0, 0, 1] }, // AA pré-flop, calme
  { e: [0.90, 0.15, 0.75, 0.00, 0.30], s: [0, 0, 1] }, // KK pré-flop
  { e: [0.85, 0.20, 0.70, 0.00, 0.40], s: [0, 0, 1] }, // QQ pré-flop
  { e: [0.92, 0.12, 0.80, 0.33, 0.20], s: [0, 0, 1] }, // Carré au flop
  { e: [0.83, 0.18, 0.70, 0.66, 0.30], s: [0, 0, 1] }, // Full au turn
  { e: [0.93, 0.10, 0.85, 1.00, 0.20], s: [0, 0, 1] }, // Couleur à la river
  { e: [0.88, 0.08, 0.90, 0.33, 0.10], s: [0, 0, 1] }, // Brelan flop, adversaire passif
  { e: [0.95, 0.25, 0.60, 1.00, 0.50], s: [0, 0, 1] }, // Main top river même sous pression
  { e: [0.80, 0.20, 0.75, 0.66, 0.25], s: [0, 0, 1] }, // Deux paires+ turn
  { e: [0.75, 0.15, 0.80, 0.33, 0.15], s: [0, 0, 1] }, // Straight flop
  { e: [0.90, 0.30, 0.65, 0.33, 0.60], s: [0, 0, 1] }, // Top pair + kicker As, sous pression

  // ---- Main forte + pot odds moyennes → suivre ------------------
  { e: [0.80, 0.40, 0.60, 0.66, 0.60], s: [0, 1, 0] }, // Flush draw + gros pot
  { e: [0.72, 0.35, 0.65, 0.33, 0.50], s: [0, 1, 0] }, // Two pair flop, relance adverse
  { e: [0.78, 0.45, 0.55, 1.00, 0.70], s: [0, 1, 0] }, // Straight river, all-in proche
  { e: [0.65, 0.30, 0.70, 0.66, 0.40], s: [0, 1, 0] }, // Paire top + bon kicker
  { e: [0.70, 0.38, 0.60, 0.33, 0.55], s: [0, 1, 0] }, // Flush draw, pot odds acceptables

  // ---- Main moyenne → suivre avec prudence ----------------------
  { e: [0.50, 0.20, 0.70, 0.00, 0.20], s: [0, 1, 0] }, // Main playable pré-flop
  { e: [0.55, 0.25, 0.65, 0.33, 0.30], s: [0, 1, 0] }, // Paire milieu flop
  { e: [0.45, 0.15, 0.75, 0.00, 0.10], s: [0, 1, 0] }, // Connecteurs suited pré-flop
  { e: [0.60, 0.28, 0.68, 0.66, 0.35], s: [0, 1, 0] }, // Outs nombreux
  { e: [0.48, 0.10, 0.80, 0.00, 0.05], s: [0, 1, 0] }, // Small pocket pair pré-flop (set mining)
  { e: [0.52, 0.22, 0.72, 0.33, 0.25], s: [0, 1, 0] }, // Draw flop + bons odds
  { e: [0.58, 0.30, 0.60, 0.33, 0.45], s: [0, 1, 0] }, // Gut-shot draw + paire
  { e: [0.42, 0.10, 0.85, 0.00, 0.08], s: [0, 1, 0] }, // Brodway cards modérées

  // ---- Main faible + pot odds élevées → se coucher --------------
  { e: [0.15, 0.55, 0.40, 0.33, 0.80], s: [1, 0, 0] }, // Rien au flop, gros bet
  { e: [0.10, 0.60, 0.35, 0.66, 0.90], s: [1, 0, 0] }, // Rien au turn, all-in
  { e: [0.20, 0.50, 0.45, 1.00, 0.85], s: [1, 0, 0] }, // Carte haute seulement, river
  { e: [0.08, 0.70, 0.30, 0.33, 0.95], s: [1, 0, 0] }, // Main poubelle, pression max
  { e: [0.12, 0.65, 0.35, 0.66, 0.90], s: [1, 0, 0] }, // 72 offsuit, rien à la table
  { e: [0.18, 0.58, 0.42, 1.00, 0.80], s: [1, 0, 0] }, // River, rien, gros pot odds

  // ---- Main faible MAIS petite mise → pot odds → suivre --------
  { e: [0.20, 0.08, 0.75, 0.33, 0.05], s: [0, 1, 0] }, // Flop, rien, check adversaire
  { e: [0.15, 0.05, 0.80, 0.00, 0.03], s: [0, 1, 0] }, // Pré-flop, juste compléter BB
  { e: [0.25, 0.10, 0.70, 0.66, 0.08], s: [0, 1, 0] }, // Turn, faible mise → voir la carte

  // ---- Situation critique (stack faible) → prudence --------------
  { e: [0.60, 0.30, 0.20, 0.66, 0.50], s: [0, 1, 0] }, // Stack bas → éviter relancer
  { e: [0.40, 0.40, 0.15, 0.33, 0.70], s: [1, 0, 0] }, // Stack critique + main moyenne
  { e: [0.70, 0.35, 0.18, 1.00, 0.60], s: [0, 1, 0] }, // Bonne main mais stack dangereux
  { e: [0.30, 0.45, 0.12, 0.66, 0.80], s: [1, 0, 0] }, // Trop faible + trop pressé

  // ---- Bluff / semi-bluff conditions ----------------------------
  { e: [0.35, 0.20, 0.80, 0.33, 0.15], s: [0, 0, 1] }, // Draw + squeeze position
  { e: [0.40, 0.18, 0.85, 0.00, 0.10], s: [0, 0, 1] }, // Représenter la force pré-flop

  // ---- River extrêmes -------------------------------------------
  { e: [0.98, 0.40, 0.70, 1.00, 0.70], s: [0, 0, 1] }, // Nuts river → value bet
  { e: [0.05, 0.80, 0.30, 1.00, 0.95], s: [1, 0, 0] }, // Bluff trop cher, river
  { e: [0.55, 0.50, 0.55, 1.00, 0.75], s: [1, 0, 0] }, // Main marginale, gros bet river
];

// ================================================================
// CLASSE PRINCIPALE
// ================================================================

export class PokerIA {

  constructor() {
    this.model       = null;
    this.estEntraine = false;
  }

  // ================================================================
  // CONSTRUCTION DU MODÈLE
  // ================================================================

  /** Construit le réseau de neurones séquentiel. */
  _construireModele() {
    const model = tf.sequential();

    // Couche d'entrée + première couche cachée
    model.add(tf.layers.dense({
      inputShape : [5],        // 5 features normalisées
      units      : 16,
      activation : 'relu',
      name       : 'cachee_1',
    }));

    // Couche cachée 2
    model.add(tf.layers.dense({
      units     : 8,
      activation: 'relu',
      name      : 'cachee_2',
    }));

    // Couche de sortie : 3 actions (softmax → somme = 1)
    model.add(tf.layers.dense({
      units     : 3,
      activation: 'softmax',
      name      : 'sortie_actions',
    }));

    // Compilation : Adam + entropie croisée (classification multi-classe)
    model.compile({
      optimizer: tf.train.adam(0.01),
      loss     : 'categoricalCrossentropy',
      metrics  : ['accuracy'],
    });

    return model;
  }

  // ================================================================
  // ENTRAÎNEMENT
  // ================================================================

  /**
   * Entraîne le modèle sur les données synthétiques.
   * Appelé UNE SEULE FOIS avant le début des parties.
   *
   * @param {number} epochs   Nombre de passes sur les données (défaut: 200)
   * @param {boolean} verbose Affiche les logs d'entraînement
   */
  async entrainer(epochs = 200, verbose = false) {
    console.log(`[PokerIA] Début de l'entraînement (${DONNEES_ENTRAINEMENT.length} exemples, ${epochs} epochs)...`);

    this.model = this._construireModele();

    // --- Préparation des tenseurs d'entraînement -----------------
    const entrees = DONNEES_ENTRAINEMENT.map(d => d.e);
    const sorties = DONNEES_ENTRAINEMENT.map(d => d.s);

    // tf.tensor2d : [nExemples, nFeatures]
    const xs = tf.tensor2d(entrees, [entrees.length, 5]);
    const ys = tf.tensor2d(sorties, [sorties.length, 3]);

    try {
      const historique = await this.model.fit(xs, ys, {
        epochs      : epochs,
        batchSize   : 16,
        shuffle     : true,
        // Validation sur 15% des données
        validationSplit: 0.15,
        callbacks   : {
          onEpochEnd: verbose
            ? (epoch, logs) => {
                if (epoch % 50 === 0) {
                  console.log(`  Epoch ${epoch} → loss: ${logs.loss.toFixed(4)}, acc: ${logs.acc?.toFixed(4) ?? '–'}`);
                }
              }
            : undefined,
        },
      });

      // Récupère les métriques finales
      const derniereLoss = historique.history.loss.at(-1);
      const derniereAcc  = historique.history.acc?.at(-1);
      console.log(`[PokerIA] Entraînement terminé → loss finale: ${derniereLoss.toFixed(4)}, accuracy: ${(derniereAcc * 100).toFixed(1)}%`);

      this.estEntraine = true;
    } finally {
      // Libération obligatoire des tenseurs d'entraînement
      xs.dispose();
      ys.dispose();
    }
  }

  // ================================================================
  // INFÉRENCE — DÉCISION À LA TABLE
  // ================================================================

  /**
   * Décide de l'action du PNJ en fonction du contexte de jeu.
   *
   * ⚠️ tf.tidy() libère automatiquement tous les tenseurs intermédiaires.
   * Le tenseur de résultat est extrait AVANT de quitter tidy(), puis
   * disposé manuellement après lecture.
   *
   * @param {number[]} contexte  Vecteur [5] de features (depuis PokerArbitre.getContexteIA())
   * @param {boolean}  debug     Affiche les probabilités en console
   * @returns {'se_coucher'|'suivre'|'relancer'} L'action choisie
   */
  decider(contexte, debug = false) {
    if (!this.estEntraine) {
      throw new Error('[PokerIA] Le modèle doit être entraîné avant de décider.');
    }

    // tf.tidy() : libère automatiquement tous les tenseurs créés dans son scope
    let probabilities;

    const probTensor = tf.tidy(() => {
      // Reshape le vecteur en tensor2d [1, 5] (batch de 1 exemple)
      const inputTensor = tf.tensor2d([contexte], [1, 5]);
      // Inférence
      return this.model.predict(inputTensor);
      // inputTensor est libéré automatiquement par tidy()
    });

    try {
      // Extraction synchrone des valeurs HORS du tidy
      probabilities = Array.from(probTensor.dataSync());
    } finally {
      // Libération manuelle du tenseur de résultat (sorti du tidy)
      probTensor.dispose();
    }

    if (debug) {
      console.log(`  [PokerIA] Probabilités :`);
      ACTIONS.forEach((action, i) => {
        const barre = '█'.repeat(Math.round(probabilities[i] * 20));
        console.log(`    ${action.padEnd(12)} : ${(probabilities[i] * 100).toFixed(1)}% ${barre}`);
      });
    }

    // Choix de l'action avec la probabilité maximale (greedy)
    const indexMax = probabilities.indexOf(Math.max(...probabilities));
    return ACTIONS[indexMax];
  }

  /**
   * Version "exploratoire" : ajoute du bruit pour éviter un comportement
   * trop prévisible (utile pour simuler plusieurs PNJ différents).
   *
   * @param {number[]} contexte
   * @param {number}   temperature  Plus élevé = plus aléatoire (défaut: 0.3)
   * @returns {string} Action choisie
   */
  deciderAvecTemperature(contexte, temperature = 0.3) {
    if (!this.estEntraine) throw new Error('[PokerIA] Modèle non entraîné.');

    let probabilities;
    const probTensor = tf.tidy(() => {
      const inputTensor = tf.tensor2d([contexte], [1, 5]);
      return this.model.predict(inputTensor);
    });

    try {
      probabilities = Array.from(probTensor.dataSync());
    } finally {
      probTensor.dispose();
    }

    // Application du bruit gaussien + renormalisation
    const bruitees = probabilities.map(p => Math.max(0, p + (Math.random() - 0.5) * temperature));
    const somme    = bruitees.reduce((a, b) => a + b, 0);
    const normees  = bruitees.map(p => p / somme);

    // Échantillonnage par roulette
    const rand   = Math.random();
    let cumul    = 0;
    for (let i = 0; i < normees.length; i++) {
      cumul += normees[i];
      if (rand < cumul) return ACTIONS[i];
    }
    return ACTIONS[2]; // fallback : relancer
  }

  /**
   * Retourne le nombre de paramètres entraînables du modèle.
   * Utile pour vérifier la complexité dans la console.
   */
  getInfosModele() {
    if (!this.model) return null;
    return {
      nbParametres : this.model.countParams(),
      couches      : this.model.layers.map(l => ({
        nom    : l.name,
        sorties: l.outputShape,
      })),
    };
  }

  /** Libère le modèle de la mémoire GPU/WASM. À appeler à la fin du jeu. */
  dispose() {
    if (this.model) {
      this.model.dispose();
      this.model       = null;
      this.estEntraine = false;
      console.log('[PokerIA] Modèle libéré de la mémoire.');
    }
  }
}