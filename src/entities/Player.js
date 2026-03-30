/**
 * Player.js
 * ---------
 * Entité du joueur : caméra FPS, déplacement manuel et gestion du solde.
 *
 * Contraintes cours respectées :
 *  ① frontVector calculé via Math.sin/cos à partir de camera.rotation.y
 *  ② Déplacement mis à l'échelle par deltaTime (indépendant du framerate)
 *  ③ Pointer Lock géré dans InputManager — Player consomme juste inputState
 *  ④ La FreeCamera gère la physique (gravité + collisions ellipsoïde)
 *
 * Pattern de déplacement (identique au cours, adapté casino FPS) :
 *   avancer  → position += frontVector   * vitesse * dt
 *   reculer  → position -= frontVector   * vitesse * dt
 *   gauche   → position -= rightVector   * vitesse * dt
 *   droite   → position += rightVector   * vitesse * dt
 *
 * Rotation souris :
 *   camera.rotation.y += mouseDeltaX * sensibilite
 *   camera.rotation.x += mouseDeltaY * sensibilite
 *   (clampée en X pour éviter le retournement)
 */

export class Player {

  /**
   * @param {BABYLON.Scene}  scene        La scène BabylonJS
   * @param {InputManager}   inputManager Gestionnaire d'entrées partagé
   * @param {Object}         options      Paramètres optionnels de configuration
   */
  constructor(scene, inputManager, options = {}) {
    this.scene        = scene;
    this.inputManager = inputManager;

    // ---- Paramètres de configuration ----------------------------
    this.vitesse       = options.vitesse      ?? 8;     // unités / seconde
    this.sensibilite   = options.sensibilite  ?? 0.002; // rad / pixel souris
    this.soldeInitial  = options.soldeInitial ?? Math.floor(Math.random() * 900) + 100; // 100–1000

    // ---- Solde de jetons du joueur ------------------------------
    this.solde = this.soldeInitial;

    // ---- Création de la caméra FPS ------------------------------
    this._creerCamera();

    console.log(`[Player] Solde initial : ${this.solde} jetons`);
  }

  // ================================================================
  // CRÉATION DE LA CAMÉRA
  // ================================================================

  _creerCamera() {
    const scene = this.scene;

    // FreeCamera : gère nativement la gravité et les collisions ellipsoïde
    this.camera = new BABYLON.FreeCamera(
      'camera_joueur',
      new BABYLON.Vector3(0, 1.7, -5), // Yeux à hauteur humaine (~1.7m)
      scene
    );

    // --- Physique caméra -----------------------------------------
    // Active la gravité (utilise scene.gravity défini dans SceneManager)
    this.camera.applyGravity     = true;
    // Active les collisions (l'ellipsoïde "corps" du joueur)
    this.camera.checkCollisions  = true;
    // Taille de l'ellipsoïde : représente le corps du joueur (épaules + hauteur)
    this.camera.ellipsoid        = new BABYLON.Vector3(0.5, 0.9, 0.5);
    // Décale le centre de l'ellipsoïde vers le bas pour que les pieds touchent le sol
    this.camera.ellipsoidOffset  = new BABYLON.Vector3(0, 0.9, 0);

    // --- Désactivation des contrôles NATIFS BabylonJS ------------
    // Le cours impose un contrôle MANUEL via inputState + frontVector.
    // On supprime les touches par défaut pour reprendre la main totale.
    this.camera.inputs.clear();

    // --- minZ réduit pour le futur crosshair ---------------------
    this.camera.minZ = 0.1;

    // Caméra active
    scene.activeCamera = this.camera;
  }

  // ================================================================
  // RENDER LOOP — appelée par main.js à chaque frame
  // ================================================================

  /**
   * Met à jour la position et la rotation de la caméra.
   * Doit être appelé APRÈS inputManager.update() dans la render loop.
   *
   * @param {number} deltaTime  Temps écoulé depuis la dernière frame (secondes)
   */
  update(deltaTime) {
    // On ne bouge que si le Pointer Lock est actif
    if (!this.inputManager.isPointerLocked) return;

    this._mettreAJourRotation();
    this._mettreAJourPosition(deltaTime);
  }

  // ================================================================
  // ROTATION (SOURIS)
  // ================================================================

  /**
   * Applique les deltas souris à la rotation de la caméra.
   * Les deltas ont déjà été accumulés par InputManager.
   */
  _mettreAJourRotation() {
    const cam = this.camera;

    // Rotation horizontale (yaw) — tourne autour de l'axe Y
    cam.rotation.y += this.inputManager.mouseDeltaX * this.sensibilite;

    // Rotation verticale (pitch) — tourne autour de l'axe X
    cam.rotation.x += this.inputManager.mouseDeltaY * this.sensibilite;

    // Clamp vertical : empêche le joueur de se retourner (±85°)
    const limiteVerticale = Math.PI / 2 * 0.94;
    cam.rotation.x = Math.max(
      -limiteVerticale,
      Math.min(limiteVerticale, cam.rotation.x)
    );
  }

  // ================================================================
  // DÉPLACEMENT (CLAVIER + frontVector + deltaTime)
  // ================================================================

  /**
   * Calcule le frontVector depuis l'angle Y de la caméra,
   * puis déplace la caméra selon les touches actives.
   *
   * Cours M. Buffa — pattern obligatoire :
   *   frontVector = new Vector3(Math.sin(rotation.y), 0, Math.cos(rotation.y))
   */
  _mettreAJourPosition(deltaTime) {
    const cam   = this.camera;
    const input = this.inputManager.inputState;
    const dist  = this.vitesse * deltaTime; // Distance parcourue cette frame

    // ---- Vecteur AVANT (projeté sur le plan horizontal XZ) ------
    // Correspond exactement à la direction où regarde le joueur (horizontal)
    const frontVector = new BABYLON.Vector3(
      Math.sin(cam.rotation.y),
      0,
      Math.cos(cam.rotation.y)
    );

    // ---- Vecteur DROIT (perpendiculaire à frontVector) ----------
    // rightVector = frontVector tourné de 90° autour de Y
    //   sin(y + π/2) = cos(y)
    //   cos(y + π/2) = -sin(y)
    const rightVector = new BABYLON.Vector3(
      Math.cos(cam.rotation.y),
      0,
      -Math.sin(cam.rotation.y)
    );

    // ---- Application du déplacement selon les touches -----------
    if (input.avancer) {
      cam.position.addInPlace(frontVector.scale(dist));
    }
    if (input.reculer) {
      cam.position.addInPlace(frontVector.scale(-dist));
    }
    if (input.gauche) {
      cam.position.addInPlace(rightVector.scale(-dist));
    }
    if (input.droite) {
      cam.position.addInPlace(rightVector.scale(dist));
    }
    // Note : la gravité (Y) est gérée automatiquement par applyGravity = true
  }

  // ================================================================
  // GESTION DU SOLDE
  // ================================================================

  /** Ajoute des jetons au solde (victoire à une table) */
  gagner(montant) {
    this.solde += montant;
    console.log(`[Player] +${montant} jetons → Solde : ${this.solde}`);
  }

  /** Retire des jetons du solde, retourne true si le joueur est ruiné */
  perdre(montant) {
    this.solde = Math.max(0, this.solde - montant);
    console.log(`[Player] -${montant} jetons → Solde : ${this.solde}`);
    return this.solde === 0; // true = Game Over
  }

  /** Indique si le joueur est à court de jetons */
  estRuine() {
    return this.solde <= 0;
  }
}