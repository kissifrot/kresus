import { driver, type Driver, type DriveStep } from "driver.js";

type Tour = "setup" | "register";
let active: Driver | undefined;
let initialized = false;

function step(element: string | undefined, title: string, description: string): DriveStep {
  return { element, popover: { title, description } };
}

function setupSteps() {
  const empty = document.querySelector("#empty-add-account");
  return [
    step(
      undefined,
      "Bienvenue dans Kresus",
      "Vos comptes et vos opérations sont enregistrés sur cet ordinateur. Vous pouvez commencer avec un compte vide ou reprendre vos données Microsoft Money.",
    ),
    step(
      empty ? "#empty-add-account" : ".add-account",
      "Créer un compte",
      "Choisissez un nom et un type de compte. Pour le solde initial, indiquez le montant disponible juste avant la première opération que vous allez saisir ou importer.",
    ),
    step(
      empty ? "#empty-import" : undefined,
      "Reprendre vos données Money",
      (empty ? "Ce bouton" : "Le menu Fichier → Importer Money") +
        " permet de récupérer vos comptes et leur historique depuis un fichier .mny. Pour un relevé OFX, créez d’abord le compte puis ouvrez-le.",
    ),
  ];
}

const registerSteps = [
  step(
    ".sidebar-accounts",
    "Passer d’un compte à l’autre",
    "Sélectionnez un compte pour afficher ses opérations. Le montant à droite de son nom indique son solde actuel.",
  ),
  step(
    ".register-table",
    "Lire les opérations",
    "Les débits correspondent aux sorties d’argent et les crédits aux entrées. La colonne Solde indique le montant disponible après chaque opération.",
  ),
  step(
    "#new-transaction",
    "Enregistrer une opération",
    "Pour un achat, indiquez le magasin comme tiers et choisissez une catégorie, par exemple Alimentation. Vous pouvez aussi saisir un revenu.",
  ),
  step(
    "#bank-import",
    "Importer un relevé",
    "Choisissez un fichier OFX de votre banque. Vérifiez les correspondances proposées avec vos opérations déjà saisies pour éviter les doublons.",
  ),
  step(
    "#start-reconciliation",
    "Vérifier le solde",
    "Pointez chaque opération retrouvée sur votre relevé dans la colonne « Pointé ». Le rapprochement vous aide à vérifier que le solde correspond à celui de la banque.",
  ),
  step(
    "#schedules-nav",
    "Prévoir et suivre vos dépenses",
    "Dans Échéances, planifiez vos paiements réguliers, comme le loyer. Ouvrez Répartition des dépenses pour voir où va votre argent par catégorie.",
  ),
];

function save(tour: Tour, index: number | null) {
  try {
    const key = "kresus.tutorial." + tour;
    if (index === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(index));
  } catch {
    // The application remains usable when the WebView blocks storage.
  }
}

export function pauseTutorial() {
  active?.destroy();
}

export function startTutorial(tour: Tour, index = 0) {
  const steps = tour === "setup" ? setupSteps() : registerSteps;
  active = driver({
    steps,
    animate: false,
    disableActiveInteraction: true,
    overlayClickBehavior: "none",
    overlayColor: "#102e25",
    overlayOpacity: 0.53,
    stagePadding: 5,
    stageRadius: 10,
    popoverClass: "kresus-tour",
    showProgress: true,
    progressText: "Étape {{current}} sur {{total}}",
    prevBtnText: "Retour",
    nextBtnText: "Suivant",
    doneBtnText: "Terminer",
    closeBtnLabel: "Passer le tutoriel",
    onPopoverRender({ closeButton }) {
      closeButton.textContent = "Passer le tutoriel";
    },
    onHighlightStarted(_, __, { index }) {
      save(tour, index ?? 0);
    },
    onDestroyed(_, __, { reason }) {
      active = undefined;
      if (reason === "done" || reason === "close" || reason === "escape") save(tour, null);
    },
  });
  active.drive(index >= 0 && index < steps.length ? index : 0);
}

export function resumeTutorial() {
  if (!initialized || active || document.querySelector("dialog[open]")) return;
  const tour = document.querySelector("#new-transaction") ? "register" : "setup";
  if (tour === "setup" && !document.querySelector("#empty-add-account")) return;
  let index;
  try {
    index = localStorage.getItem("kresus.tutorial." + tour);
  } catch {
    return;
  }
  if (index !== null) startTutorial(tour, Number.parseInt(index, 10));
}

export function initializeTutorials(firstRun: boolean, warning: string | null) {
  initialized = true;
  if (firstRun) {
    save("setup", 0);
    save("register", 0);
  }
  if (!warning) resumeTutorial();
}
