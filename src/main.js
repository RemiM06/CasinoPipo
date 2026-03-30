/**
 * main.js
 * -------
 * Point d'entrée principal du jeu CasinoPipo.
 *
 * Responsabilités :
 *  - Créer le moteur BabylonJS (Engine) et la scène.
 *  - Instancier et initialiser chaque module dans le bon ordre.
 *  - Lancer la render loop et dispatcher les updates.
 *
 * Ordre d'initialisation imposé :
 *   1. Engine + Scene
 *   2. InputManager  (doit exister avant Player)
 *   3. SceneManager  (sol + murs + lumières)
 *   4. Player        (caméra FPS, consomme inputManager)
 *   [TF.js + PNJ + Tables → étapes suivantes]
 *
 * Render loop (ordre des appels à chaque frame) :
 *   ① inputManager.update()   — reset des deltas one-shot
 *   ② player.update(deltaTime) — déplacement + rotation caméra
 *   ③ scene.render()           — BabylonJS rasterise tout
 */

import { InputManager } from './core/InputManager.js';
import { SceneManager  } from './core/SceneManager.js';
import { Player        } from './entities/Player.js';

// ============================================================
// INITIALISATION DU MOTEUR
// ============================================================

const canvas  = document.getElementById('renderCanvas');
const overlay = document.getElementById('overlay');

// Création du moteur BabylonJS
// `adaptToDeviceRatio: true` assure un rendu net sur les écrans HD
const engine = new BABYLON.Engine(canvas, true, {
  adaptToDeviceRatio: true,
  preserveDrawingBuffer: true,
});

// ============================================================
// CRÉATION DE LA SCÈNE
// ============================================================

const scene = new BABYLON.Scene(engine);

// ============================================================
// INSTANCIATION DES MODULES (ordre strict)
// ============================================================

// 1. InputManager — doit être créé en premier
const inputManager = new InputManager(canvas, overlay);

// 2. SceneManager — construit l'environnement 3D (sol, murs, lumières)
const sceneManager = new SceneManager(scene);

// 3. Player — caméra FPS, consomme inputManager
const player = new Player(scene, inputManager, {
  vitesse     : 8,     // unités BabylonJS / seconde
  sensibilite : 0.002, // rad / pixel souris
  // soldeInitial : optionnel, aléatoire par défaut
});

// ============================================================
// RENDER LOOP PRINCIPALE
// ============================================================

engine.runRenderLoop(() => {
  // deltaTime en secondes (BabylonJS fournit getTimeStep() en ms)
  const deltaTime = engine.getDeltaTime() / 1000;

  // ① Reset des deltas souris (one-shot, consommés par Player)
  inputManager.update();

  // ② Déplacement + rotation de la caméra joueur
  player.update(deltaTime);

  // ③ Rendu BabylonJS
  scene.render();
});

// ============================================================
// RESIZE
// ============================================================

// Adapte le moteur si la fenêtre est redimensionnée
window.addEventListener('resize', () => engine.resize());

// ============================================================
// EXPORTS (pour les modules futurs : tables, PNJ, etc.)
// ============================================================

// On exporte scene et player pour que les prochains modules
// puissent s'y greffer sans re-créer de dépendances.
export { scene, player, inputManager, sceneManager };