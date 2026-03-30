/**
 * test-poker-console.js
 * ---------------------
 * Script de test Node.js — simule N manches de poker en console.
 * Valide la logique de PokerArbitre + la stratégie de PokerIA.
 *
 * Lancer avec :
 *   node src/tables/poker/test-poker-console.js
 *
 * (Nécessite "type": "module" dans package.json)
 *
 * Ce script simule un joueur "HUMAIN_TEST" qui joue de manière simple
 * (heuristique basée sur la force de sa main) pour tester l'arbitre
 * contre le PNJ IA TF.js.
 */

import { PokerArbitre } from '../../games/poker/PokerArbitre.js';
import { PokerIA       } from '../../games/poker/PokerIA.js';

// ================================================================
// PARAMÈTRES DE LA SIMULATION
// ================================================================

const NB_MANCHES    = 5;    // Nombre de manches à simuler
const STACK_DEPART  = 500;  // Jetons de départ
const DEBUG_IA      = true; // Affiche les probabilités de l'IA

// ================================================================
// STRATÉGIE SIMPLE DU JOUEUR "HUMAIN_TEST"
// ================================================================

/**
 * Simule la décision du joueur humain (pour le test).
 * Stratégie simple basée sur la force de sa main.
 *
 * @param {PokerArbitre} arbitre
 * @returns {'se_coucher'|'suivre'|'relancer'}
 */
function decisionJoueurTest(arbitre) {
  const force     = arbitre.evaluerForce('joueur');
  const potOdds   = arbitre.pot > 0
    ? arbitre.miseEnCours / (arbitre.pot + arbitre.miseEnCours)
    : 0;

  // Stratégie basique : thresholds de force
  if (force > 0.75)                      return 'relancer';
  if (force > 0.35 || potOdds < 0.15)   return 'suivre';
  return 'se_coucher';
}

// ================================================================
// SIMULATION D'UN ROND D'ENCHÈRES
// ================================================================

/**
 * Joue un round d'enchères complet (joueur puis PNJ ou vice-versa).
 * Dans cette implémentation simplifiée : le joueur agit en premier,
 * puis le PNJ répond.
 *
 * @param {PokerArbitre} arbitre
 * @param {PokerIA}      ia
 */
function jouerRondEncheres(arbitre, ia) {
  if (arbitre.phase === 'FIN') return;

  console.log(`\n  ── Enchères [${arbitre.phase}] ──`);

  // --- Action du JOUEUR ----------------------------------------
  const actionJoueur = decisionJoueurTest(arbitre);
  console.log(`  Joueur décide : ${actionJoueur.toUpperCase()}`);
  arbitre.appliquerAction('joueur', actionJoueur);

  if (arbitre.phase === 'FIN') return;

  // --- Action du PNJ (IA TF.js) --------------------------------
  const contexte = arbitre.getContexteIA();
  console.log(`  [PokerIA] Contexte reçu : [${contexte.map(v => v.toFixed(2)).join(', ')}]`);
  const actionPNJ = ia.decider(contexte, DEBUG_IA);
  console.log(`  PNJ    décide : ${actionPNJ.toUpperCase()}`);
  arbitre.appliquerAction('pnj', actionPNJ);
}

// ================================================================
// SIMULATION D'UNE MANCHE COMPLÈTE
// ================================================================

/**
 * Joue une manche entière :
 *   Distribution → Pré-Flop → Flop → Turn → River → Showdown
 *
 * @param {PokerArbitre} arbitre
 * @param {PokerIA}      ia
 * @param {number}       numManche  Numéro de la manche (affichage)
 */
function jouerManche(arbitre, ia, numManche) {
  console.log(`\n${'═'.repeat(60)}`);
  console.log(`  MANCHE ${numManche}`);
  console.log(`  Stacks → Joueur: ${arbitre.stacks.joueur} | PNJ: ${arbitre.stacks.pnj}`);
  console.log(`${'═'.repeat(60)}`);

  // Démarre la manche (distribution + blindes)
  const etatInitial = arbitre.demarrerManche();
  console.log(`\n  Cartes Joueur : [${etatInitial.mainJoueur.join(' ')}]`);
  console.log(`  Cartes PNJ    : [??] (cachées)`);
  console.log(`  Pot initial   : ${etatInitial.pot}`);

  // ---- PRE_FLOP -----------------------------------------------
  jouerRondEncheres(arbitre, ia);
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);

  // ---- FLOP ---------------------------------------------------
  arbitre.passerPhase();
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);
  jouerRondEncheres(arbitre, ia);
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);

  // ---- TURN ---------------------------------------------------
  arbitre.passerPhase();
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);
  jouerRondEncheres(arbitre, ia);
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);

  // ---- RIVER --------------------------------------------------
  arbitre.passerPhase();
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);
  jouerRondEncheres(arbitre, ia);
  if (arbitre.phase === 'FIN') return afficherResultat(arbitre);

  // ---- SHOWDOWN -----------------------------------------------
  arbitre.passerPhase(); // déclenche _resoudreShowdown()
  afficherResultat(arbitre);
}

/** Affiche le résultat final de la manche. */
function afficherResultat(arbitre) {
  const etat = arbitre.getEtatPublic();
  console.log(`\n  ── RÉSULTAT ──`);
  console.log(`  ${etat.descriptionFin}`);
  console.log(`  Stacks → Joueur: ${etat.stacks.joueur} | PNJ: ${etat.stacks.pnj}`);
}

// ================================================================
// POINT D'ENTRÉE PRINCIPAL
// ================================================================

async function main() {
  console.log('╔════════════════════════════════════════════════════╗');
  console.log('║        CasinoPipo — Test Poker Console             ║');
  console.log('╚════════════════════════════════════════════════════╝\n');

  // ---- Initialisation de l'IA --------------------------------
  const ia = new PokerIA();
  await ia.entrainer(300, true); // 300 epochs, logs activés

  console.log('\n  Infos modèle :', JSON.stringify(ia.getInfosModele(), null, 2));

  // ---- Initialisation de l'arbitre ---------------------------
  // Un seul arbitre réutilisé entre les manches (stacks persistants)
  const arbitre = new PokerArbitre(STACK_DEPART, STACK_DEPART);

  // ---- Vérification de la mémoire TF.js avant les parties ----
  console.log(`\n[TF.js] Tenseurs en mémoire avant les parties : ${tf.memory().numTensors}`);

  // ---- Boucle de manches -------------------------------------
  let mancheNum = 0;
  while (
    mancheNum < NB_MANCHES &&
    arbitre.stacks.joueur > arbitre.grosseBlinde &&
    arbitre.stacks.pnj    > arbitre.grosseBlinde
  ) {
    mancheNum++;
    jouerManche(arbitre, ia, mancheNum);
  }

  // ---- Bilan final -------------------------------------------
  console.log(`\n${'═'.repeat(60)}`);
  console.log('  BILAN FINAL');
  console.log(`${'═'.repeat(60)}`);
  console.log(`  Manches jouées : ${mancheNum}`);
  console.log(`  Stack Joueur   : ${arbitre.stacks.joueur}`);
  console.log(`  Stack PNJ      : ${arbitre.stacks.pnj}`);

  if (arbitre.stacks.joueur <= arbitre.grosseBlinde) {
    console.log('  → 💀 GAME OVER — Le joueur est ruiné !');
  } else if (arbitre.stacks.pnj <= arbitre.grosseBlinde) {
    console.log('  → 🏆 VICTOIRE — Le PNJ est ruiné !');
  } else {
    console.log('  → Session terminée (limite de manches atteinte).');
  }

  // ---- Vérification mémoire TF.js après les parties ----------
  console.log(`\n[TF.js] Tenseurs en mémoire après les parties : ${tf.memory().numTensors}`);

  // ---- Libération du modèle ----------------------------------
  ia.dispose();
  console.log(`[TF.js] Tenseurs après dispose()             : ${tf.memory().numTensors}`);

  console.log('\n✅ Test terminé sans erreur.\n');
}

// Import tf ici pour le check mémoire (déjà importé dans PokerIA.js mais
// on en a besoin directement dans ce script)
import * as tf from '@tensorflow/tfjs';

main().catch(err => {
  console.error('[ERREUR FATALE]', err);
  process.exit(1);
});