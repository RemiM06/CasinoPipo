/**
 * InputManager.js
 * ---------------
 * Gestion CENTRALISÉE de toutes les entrées clavier et souris.
 *
 * Responsabilités :
 *  - Maintenir un objet `inputState` reflétant l'état instantané des touches.
 *  - Gérer le verrouillage du pointeur (Pointer Lock API W3C).
 *  - Accumuler les deltas souris entre deux frames pour la rotation caméra.
 *
 * Utilisation dans la render loop :
 *  - Appeler `inputManager.update()` EN PREMIER dans la boucle pour
 *    remettre à zéro les deltas one-shot après leur consommation.
 */

export class InputManager {

  /**
   * @param {HTMLCanvasElement} canvas  Le canvas BabylonJS
   * @param {HTMLElement}       overlay L'overlay d'instructions à masquer
   */
  constructor(canvas, overlay) {
    this.canvas  = canvas;
    this.overlay = overlay;

    // ----------------------------------------------------------------
    // État des touches : true = enfoncée, false = relâchée
    // ----------------------------------------------------------------
    this.inputState = {
      avancer  : false,   // Z ou W
      reculer  : false,   // S
      gauche   : false,   // Q ou A
      droite   : false,   // D
      action   : false,   // Clic gauche (interaction / tir rayon)
    };

    // Déltas souris accumulés sur la frame courante (remis à 0 dans update())
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;

    // Le Pointer Lock est-il actif ?
    this.isPointerLocked = false;

    this._bindEvents();
  }

  // ================================================================
  // MÉTHODES PRIVÉES — Liaison des événements
  // ================================================================

  _bindEvents() {
    // ---- Clavier ------------------------------------------------
    document.addEventListener('keydown', (e) => this._onKeyChange(e, true));
    document.addEventListener('keyup',   (e) => this._onKeyChange(e, false));

    // ---- Pointer Lock -------------------------------------------
    // On demande le verrouillage quand le joueur clique sur le canvas
    this.canvas.addEventListener('click', () => {
      if (!this.isPointerLocked) {
        this.canvas.requestPointerLock();
      }
    });

    // Écouteur de changement d'état du Pointer Lock
    document.addEventListener('pointerlockchange', () => this._onPointerLockChange());
    document.addEventListener('pointerlockerror',  () => {
      console.warn('[InputManager] Pointer Lock refusé par le navigateur.');
    });

    // ---- Mouvement souris (uniquement si Pointer Lock actif) ----
    document.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked) return;
      // On accumule les deltas bruts entre deux frames
      this.mouseDeltaX += e.movementX;
      this.mouseDeltaY += e.movementY;
    });

    // ---- Clic gauche (interaction via raycast) -------------------
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.isPointerLocked) {
        this.inputState.action = true;
      }
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.inputState.action = false;
      }
    });
  }

  /**
   * Met à jour inputState en fonction d'un événement clavier.
   * Gère ZQSD (clavier AZERTY) et WASD (QWERTY) simultanément.
   */
  _onKeyChange(event, isPressed) {
    // Empêche le scroll de la page avec les flèches / espace
    if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code)) {
      event.preventDefault();
    }

    switch (event.code) {
      case 'KeyZ': case 'KeyW': this.inputState.avancer = isPressed; break;
      case 'KeyS':              this.inputState.reculer = isPressed; break;
      case 'KeyQ': case 'KeyA': this.inputState.gauche  = isPressed; break;
      case 'KeyD':              this.inputState.droite  = isPressed; break;
    }
  }

  /**
   * Callback déclenché à chaque changement d'état du Pointer Lock.
   */
  _onPointerLockChange() {
    this.isPointerLocked = (document.pointerLockElement === this.canvas);

    if (this.isPointerLocked) {
      // Masquer l'overlay d'instructions
      this.overlay.classList.add('hidden');
    } else {
      // Ré-afficher l'overlay et stopper tout mouvement en cours
      this.overlay.classList.remove('hidden');
      this._resetAllKeys();
    }
  }

  /**
   * Remet toutes les touches à false (ex : lors du déverrouillage).
   */
  _resetAllKeys() {
    for (const key of Object.keys(this.inputState)) {
      this.inputState[key] = false;
    }
  }

  // ================================================================
  // MÉTHODE PUBLIQUE — Appelée en début de render loop
  // ================================================================

  /**
   * Remet à zéro les deltas one-shot après qu'ils ont été consommés
   * par les entités qui les lisent (ex : Player).
   * Doit être appelé EN PREMIER dans la render loop.
   */
  update() {
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  }
}