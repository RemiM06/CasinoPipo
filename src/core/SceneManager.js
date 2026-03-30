/**
 * SceneManager.js
 * ---------------
 * Construction et configuration de l'environnement 3D de la scène.
 *
 * Responsabilités :
 *  - Créer le sol (primitives BabylonJS, PAS de HeightMap car intérieur plat).
 *  - Créer les murs délimitant la zone de jeu (greyboxing absolu).
 *  - Configurer la gravité, les collisions de scène et le brouillard d'ambiance.
 *  - Placer les sources lumineuses (HemisphericLight ambiance + PointLights casino).
 *  - Appliquer les matériaux de couleur aux surfaces (pas de textures externes).
 *
 * Contrainte cours :
 *  Aucun import de modèle .glb / .babylon. Uniquement les primitives MeshBuilder.
 *
 * Interface avec la render loop :
 *  Passif après l'initialisation — aucun update() nécessaire à ce stade.
 */

export class SceneManager {

  /**
   * @param {BABYLON.Scene} scene  La scène BabylonJS déjà créée
   */
  constructor(scene) {
    this.scene = scene;
    this._configurePhysique();
    this._creerLumieres();
    this._creerSol();
    this._creerMurs();
    this._creerPlafond();
  }

  // ================================================================
  // PHYSIQUE & BROUILLARD
  // ================================================================

  _configurePhysique() {
    const scene = this.scene;

    // Gravité simulée : pousse la caméra vers le bas comme dans le cours.
    // Valeur identique à l'exemple tp1_exemple4 de M. Buffa.
    scene.gravity = new BABYLON.Vector3(0, -0.98, 0);

    // Active les collisions globalement sur la scène
    scene.collisionsEnabled = true;

    // Brouillard linéaire : crée une atmosphère confinée de casino (optionnel)
    scene.fogMode    = BABYLON.Scene.FOGMODE_LINEAR;
    scene.fogColor   = new BABYLON.Color3(0.05, 0.02, 0.08); // violet sombre
    scene.fogStart   = 25;
    scene.fogEnd     = 60;
  }

  // ================================================================
  // LUMIÈRES
  // ================================================================

  _creerLumieres() {
    const scene = this.scene;

    // Lumière ambiante globale : éclairage de base faible (ambiance tamisée casino)
    const ambiance = new BABYLON.HemisphericLight(
      'lumiere_ambiance',
      new BABYLON.Vector3(0, 1, 0),
      scene
    );
    ambiance.intensity    = 0.3;
    ambiance.diffuse      = new BABYLON.Color3(0.8, 0.75, 0.6);  // blanc chaud
    ambiance.groundColor  = new BABYLON.Color3(0.1, 0.05, 0.1);  // reflet sol sombre

    // --- Points lumineux : lustre central du casino ---
    const lustre = new BABYLON.PointLight('lustre', new BABYLON.Vector3(0, 7, 0), scene);
    lustre.diffuse    = new BABYLON.Color3(1, 0.95, 0.7);  // jaune chaud
    lustre.intensity  = 1.2;
    lustre.range      = 30;

    // --- Lumières d'ambiance colorées (style néon casino) ---
    const neonsPositions = [
      { pos: new BABYLON.Vector3( 10, 5,  10), couleur: new BABYLON.Color3(0.8, 0.1, 0.1) }, // rouge
      { pos: new BABYLON.Vector3(-10, 5,  10), couleur: new BABYLON.Color3(0.1, 0.8, 0.3) }, // vert
      { pos: new BABYLON.Vector3( 10, 5, -10), couleur: new BABYLON.Color3(0.1, 0.3, 0.9) }, // bleu
      { pos: new BABYLON.Vector3(-10, 5, -10), couleur: new BABYLON.Color3(0.9, 0.6, 0.1) }, // orange
    ];

    neonsPositions.forEach(({ pos, couleur }, i) => {
      const neon = new BABYLON.PointLight(`neon_${i}`, pos, scene);
      neon.diffuse   = couleur;
      neon.intensity = 0.6;
      neon.range     = 15;
    });
  }

  // ================================================================
  // GÉOMÉTRIES — SOL, MURS, PLAFOND
  // ================================================================

  _creerSol() {
    const scene = this.scene;

    // Sol plat (casino intérieur → pas de HeightMap nécessaire)
    const sol = BABYLON.MeshBuilder.CreateGround('sol', {
      width    : 40,
      height   : 40,  // "depth" en BabylonJS
      subdivisions: 2,
    }, scene);

    // Matériau : moquette sombre bordeaux
    const matSol = new BABYLON.StandardMaterial('mat_sol', scene);
    matSol.diffuseColor  = new BABYLON.Color3(0.3, 0.02, 0.05);
    matSol.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
    sol.material = matSol;

    // Active les collisions sur le sol
    sol.checkCollisions = true;

    // Stocke la référence pour usage externe (ex : followGround des PNJ)
    this.sol = sol;
  }

  _creerMurs() {
    const scene    = this.scene;
    const hauteur  = 8;
    const demiCote = 20;  // moitié de la largeur du sol (40 / 2)
    const epaisseur = 0.5;

    // Matériau commun pour tous les murs
    const matMur = new BABYLON.StandardMaterial('mat_mur', scene);
    matMur.diffuseColor  = new BABYLON.Color3(0.15, 0.12, 0.18);
    matMur.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);

    const definitionsMurs = [
      // [nom,         largeur,   epaisseur, position (x, y, z)]
      ['mur_nord',  40,        epaisseur,  0,          hauteur / 2,  demiCote],
      ['mur_sud',   40,        epaisseur,  0,          hauteur / 2, -demiCote],
      ['mur_est',   epaisseur, 40,          demiCote,  hauteur / 2,  0],
      ['mur_ouest', epaisseur, 40,         -demiCote,  hauteur / 2,  0],
    ];

    this.murs = definitionsMurs.map(([nom, larg, prof, x, y, z]) => {
      const mur = BABYLON.MeshBuilder.CreateBox(nom, {
        width  : larg,
        height : hauteur,
        depth  : prof,
      }, scene);
      mur.position.set(x, y, z);
      mur.material       = matMur;
      mur.checkCollisions = true;
      return mur;
    });
  }

  _creerPlafond() {
    const scene = this.scene;

    const plafond = BABYLON.MeshBuilder.CreateBox('plafond', {
      width : 40,
      height: 0.3,
      depth : 40,
    }, scene);
    plafond.position.y = 8;

    const matPlafond = new BABYLON.StandardMaterial('mat_plafond', scene);
    matPlafond.diffuseColor  = new BABYLON.Color3(0.1, 0.08, 0.12);
    matPlafond.specularColor = new BABYLON.Color3(0, 0, 0);
    plafond.material = matPlafond;

    // Le plafond n'a pas besoin de collisions (la caméra ne saute pas)
    plafond.checkCollisions = false;
  }

  // ================================================================
  // ACCESSEUR
  // ================================================================

  /** Retourne le mesh sol (utile pour les PNJ qui doivent rester au sol) */
  getSol() { return this.sol; }
}