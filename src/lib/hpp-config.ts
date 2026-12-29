/**
 * Configuration centralisée HPP Import-Export — QR Experience
 * Source unique de vérité pour toutes les données institutionnelles, commerciales
 * et de contact affichées sur la page publique.
 *
 * RÈGLE DE FIDÉLITÉ : aucune coordonnée non vérifiée n'est présentée comme officielle.
 * Chaque donnée porte un `status` :
 *   - 'confirmed'  : information établie par les sources (mémo + supports visuels cohérents)
 *   - 'toConfirm'  : information déclarée ou divergente — à valider par la direction
 *
 * Les éléments 'toConfirm' ne sont pas présentés comme officiels sur la page publique :
 * le frontend rend un état explicite (« à confirmer », « à venir », bouton désactivé).
 */

export type DataStatus = 'confirmed' | 'toConfirm';

export interface PhoneContact {
  id: string;
  label: string;
  display: string;        // +243 813 365 787
  tel: string;            // +243813365787 (format tel:)
  status: DataStatus;
  note?: string;
}

export interface SocialLink {
  platform: string;
  handle: string;         // identifiant public recherché (à créer)
  url: string | null;     // null tant que le compte officiel n'est pas créé
  status: DataStatus;
}

export interface ServiceItem {
  id: string;
  name: string;
  short: string;
  long: string;
  /** Nom de l'icône Lucide (doit exister dans lucide-react) */
  icon: string;
  /** Chemin de l'image illustrative (dans /public) */
  image: string;
  included: string[];
  profile: string;
  exclusions?: string[];
}

export interface DestinationItem {
  id: string;
  city: string;
  country: string;
  flag: string;            // emoji drapeau
  role: string;
  services: string[];
  status: DataStatus;     // statut du relais (bureau propre / correspondant / partenaire)
  statusLabel: string;
}

export interface ProcessStep {
  step: number;
  title: string;
  desc: string;
}

export const hppConfig = {
  // ---------- Identité ----------
  company: {
    name: 'HPP Import-Export',
    acronym: 'HPP',
    acronymMeaning: 'Harmonie Pick and Pay',
    acronymMeaningStatus: 'toConfirm' as DataStatus,
    tagline: 'Global Logistics, Trusted Partners',
    taglineStatus: 'toConfirm' as DataStatus,
    sloganFr: 'Votre partenaire, vos opportunités mondiales',
    presentation:
      "Intégrateur logistique international basé à Kinshasa (République Démocratique du Congo), HPP Import-Export connecte les opérateurs économiques congolais aux grands flux du commerce mondial — Chine, Dubaï, Paris et Bruxelles.",
    valueProp:
      "Un interlocuteur unique, de proximité, qui prend en charge l'ensemble de votre chaîne d'approvisionnement — du sourcing à la livraison, dédouanement inclus.",
    domains: [
      'Sourcing & approvisionnement',
      'Fret aérien & maritime',
      'Groupage LCL / conteneurs FCL',
      'Dédouanement & logistique',
      'Importation de véhicules',
      'Voyages d’affaires',
    ],
    director: 'Mme Harmonie Bayenga Lulendo',
    directorStatus: 'toConfirm' as DataStatus,
    baseCity: 'Kinshasa',
    baseCountry: 'République Démocratique du Congo',
    baseStatus: 'confirmed' as DataStatus,
  },

  // ---------- Coordonnées ----------
  // Téléphones : cohérents sur 3+ supports visuels (déclarés, à valider par la direction)
  phones: [
    {
      id: 'phone-rdc-1',
      label: 'Téléphone (RDC)',
      display: '+243 813 365 787',
      tel: '+243813365787',
      status: 'toConfirm' as DataStatus,
      note: 'Coordonnée issue des supports visuels — à valider par la direction',
    },
    {
      id: 'phone-rdc-2',
      label: 'Téléphone (RDC)',
      display: '+243 999 595 488',
      tel: '+243999595488',
      status: 'toConfirm' as DataStatus,
      note: 'Coordonnée issue des supports visuels — à valider par la direction',
    },
  ] satisfies PhoneContact[],
  whatsapp: {
    display: '+971 554 658 710',
    e164: '+971554658710', // format wa.me (sans + ni espaces)
    waMe: 'https://wa.me/971554658710',
    status: 'toConfirm' as DataStatus,
    note: 'WhatsApp Business (Émirats Arabes Unis) — à valider par la direction',
  },
  email: {
    address: null as string | null, // 3 variantes contradictoires -> aucune publiée
    status: 'toConfirm' as DataStatus,
    note: 'Adresse e-mail à valider (3 variantes présentes sur les supports)',
  },
  address: {
    commune: 'Limete, Kinshasa',
    country: 'République Démocratique du Congo',
    full: null as string | null, // 3 adresses divergentes -> non publiée
    communeStatus: 'confirmed' as DataStatus,
    fullStatus: 'toConfirm' as DataStatus,
    note: 'Commune de Limete (Kinshasa) établie ; adresse précise à confirmer (3 variantes sur les supports)',
    mapQuery: 'Limete, Kinshasa, République Démocratique du Congo',
  },
  website: {
    url: 'https://qr.hpph.net', // domaine officiel de production (en cours de déploiement / DNS à valider)
    status: 'toConfirm' as DataStatus,
    note: 'Nom de domaine officiel : qr.hpph.net (déploiement en cours, DNS à valider)',
  },

  // ---------- Réseaux sociaux (aucun compte officiel confirmé) ----------
  socials: [
    { platform: 'WhatsApp Business', handle: '+971 554 658 710', url: 'https://wa.me/971554658710', status: 'toConfirm' as DataStatus },
    { platform: 'Facebook', handle: '@hpp.importexport', url: null, status: 'toConfirm' as DataStatus },
    { platform: 'Instagram', handle: '@hpp.importexport', url: null, status: 'toConfirm' as DataStatus },
    { platform: 'LinkedIn', handle: 'hpp-import-export', url: null, status: 'toConfirm' as DataStatus },
    { platform: 'YouTube', handle: '@hppimportexport', url: null, status: 'toConfirm' as DataStatus },
  ] satisfies SocialLink[],

  // ---------- Services ----------
  services: [
    {
      id: 'import-export',
      name: 'Import-export & commerce international',
      short: 'Orchestration des flux d’échanges entre la RDC et les hubs internationaux.',
      long: "HPP pilote les opérations d’importation et d’expédition entre la RDC et les grandes places marchandes (Chine, Dubaï, France, Belgique), avec conseil sur la faisabilité, choix du mode de transport et coordination des intervenants.",
      icon: 'Globe2',
      image: '/services/import-export.webp',
      included: ['Conseil de faisabilité', 'Choix du mode de transport', 'Coordination des intervenants', 'Suivi d’expédition'],
      profile: 'Commerçants, importateurs, PME, particuliers',
    },
    {
      id: 'achat-appro',
      name: 'Achat & approvisionnement',
      short: 'Règlement du fournisseur à l’étranger et enlèvement de la marchandise (service « Pay »).',
      long: "HPP règle le fournisseur à l’étranger pour le compte du client, suit la commande et enlève la marchandise chez le fournisseur (service « Pick »), pour sécuriser la chaîne d’approvisionnement.",
      icon: 'ShoppingCart',
      image: '/services/achat-appro.webp',
      included: ['Versement au fournisseur selon mandat', 'Suivi de commande', 'Enlèvement chez le fournisseur', 'Réception et contrôle de base'],
      profile: 'Clients sans moyen de paiement à l’étranger ou souhaitant déléguer',
    },
    {
      id: 'sourcing',
      name: 'Sourcing de fournisseurs',
      short: 'Recherche, vérification et sélection de fournisseurs fiables.',
      long: "Identification et sélection de fournisseurs fiables sur les marchés cibles (principalement Chine et Dubaï), avec demande de devis fournisseurs, comparaison et présentation d’une short-list.",
      icon: 'Search',
      image: '/services/sourcing.webp',
      included: ['Recherche selon cahier des charges', 'Vérification de fiabilité', 'Comparaison de devis', 'Présentation d’une short-list'],
      profile: 'Opérateurs ne connaissant pas le marché d’approvisionnement',
    },
    {
      id: 'fret-aerien',
      name: 'Fret aérien',
      short: 'Expédition rapide par voie aérienne pour colis urgents.',
      long: "Expédition de marchandises par voie aérienne pour les colis urgents ou de faible volume/poids, avec réservation de capacité, enlèvement et suivi.",
      icon: 'Plane',
      image: '/services/fret-aerien.webp',
      included: ['Réservation de capacité', 'Enlèvement', 'Préparation du dossier de transport', 'Suivi'],
      profile: 'Clients recherchant la rapidité (électronique, pièces, échantillons)',
    },
    {
      id: 'fret-maritime',
      name: 'Fret maritime',
      short: 'Expédition de marchandises volumineuses ou lourdes par voie maritime.',
      long: "Expédition de marchandises volumineuses ou lourdes par voie maritime, en conteneur complet (FCL) ou en groupage (LCL), avec réservation, enlèvement et suivi portuaire.",
      icon: 'Ship',
      image: '/services/fret-maritime.webp',
      included: ['Réservation', 'Enlèvement', 'Embarquement', 'Suivi portuaire'],
      profile: 'Importateurs de volumes importants',
    },
    {
      id: 'groupage',
      name: 'Groupage & conteneurs LCL/FCL',
      short: 'Solutions flexibles : groupage partagé (LCL) ou conteneur privatif (FCL).',
      long: "Le groupage LCL consolide les marchandises de plusieurs clients dans un même conteneur pour optimiser le coût ; le conteneur FCL privatise un conteneur complet pour un seul opérateur.",
      icon: 'Container',
      image: '/services/groupage.webp',
      included: ['Consolidation (LCL)', 'Mise à disposition (FCL)', 'Chargement', 'Suivi'],
      profile: 'Volumes intermédiaires à importants',
    },
    {
      id: 'expedition-colis',
      name: 'Expédition de colis',
      short: 'Expédition express de colis depuis Dubaï, Chine, France et Belgique.',
      long: "Prise en charge, étiquetage, envoi, suivi et livraison de colis individuels vers et depuis les hubs de Dubaï, Chine, France et Belgique.",
      icon: 'Package',
      image: '/services/expedition-colis.webp',
      included: ['Prise en charge', 'Étiquetage', 'Envoi & suivi', 'Livraison à Kinshasa'],
      profile: 'Expéditeurs de petits colis, e-commerçants, particuliers',
    },
    {
      id: 'dedouanement',
      name: 'Dédouanement & accompagnement administratif',
      short: 'Formalités douanières côté RDC, calcul des droits et taxes, mainlevée.',
      long: "Prise en charge des formalités douanières côté RDC : préparation du dossier, calcul des droits et taxes, déclaration douanière et suivi de la mainlevée (selon le mandat convenu).",
      icon: 'FileCheck2',
      image: '/services/dedouanement.webp',
      included: ['Préparation du dossier', 'Calcul des droits et taxes', 'Déclaration douanière', 'Suivi de mainlevée'],
      profile: 'Tout importateur souhaitant déléguer les formalités',
    },
    {
      id: 'vehicules',
      name: 'Vente & importation de véhicules',
      short: 'Achat sur commande de véhicules de marques sélectionnées, importation sécurisée.',
      long: "Acquisition sur commande de véhicules de marques déterminées par le client (Toyota, Lexus, Hyundai et autres, sur commande), avec achat, expédition, dédouanement et livraison.",
      icon: 'Car',
      image: '/services/vehicules.webp',
      included: ['Recherche du véhicule', 'Achat selon mandat', 'Expédition', 'Dédouanement & livraison'],
      profile: 'Acquéreurs de véhicules (particuliers et professionnels)',
    },
    {
      id: 'voyages-affaires',
      name: 'Assistance aux voyages d’affaires',
      short: 'Visas, lettres d’invitation et hébergement pour Canton, Yiwu, Dubaï.',
      long: "Facilitation de l’obtention des visas pour Dubaï, édition des lettres d’invitation pour la Chine, et réservation d’hébergements adaptés près des marchés professionnels.",
      icon: 'PlaneTakeoff',
      image: '/services/voyages-affaires.webp',
      included: ['Accompagnement des dossiers de visa', 'Lettres d’invitation (Chine)', 'Réservation d’hébergement', 'Conseils de voyage'],
      profile: 'Opérateurs se rendant à Canton, Yiwu, Shanghai ou Dubaï',
    },
  ] satisfies ServiceItem[],

  // ---------- Destinations ----------
  destinations: [
    {
      id: 'kinshasa',
      city: 'Kinshasa',
      country: 'République Démocratique du Congo',
      flag: '🇨🇩',
      role: 'Base opérationnelle de réception et de livraison.',
      services: ['Réception', 'Stockage temporaire', 'Dédouanement', 'Livraison'],
      status: 'confirmed',
      statusLabel: 'Siège — base opérationnelle',
    },
    {
      id: 'dubai',
      city: 'Dubaï',
      country: 'Émirats Arabes Unis',
      flag: '🇦🇪',
      role: 'Hub de transit, d’optimisation et de réexpédition rapide.',
      services: ['Transit', 'Réexpédition', 'Expédition de colis'],
      status: 'toConfirm',
      statusLabel: 'Relais — statut juridique à confirmer',
    },
    {
      id: 'chine',
      city: 'Chine',
      country: 'Grandes villes (Guangzhou / Yiwu / Shanghai)',
      flag: '🇨🇳',
      role: 'Source principale d’approvisionnement en produits manufacturés.',
      services: ['Sourcing', 'Achat assisté', 'Fret', 'Lettres d’invitation'],
      status: 'toConfirm',
      statusLabel: 'Relais — statut juridique à confirmer',
    },
    {
      id: 'paris',
      city: 'Paris',
      country: 'France',
      flag: '🇫🇷',
      role: 'Hub d’approvisionnement francophone pour le fret et le négoce européen.',
      services: ['Fret', 'Expédition de colis'],
      status: 'toConfirm',
      statusLabel: 'Relais — existence à confirmer',
    },
    {
      id: 'bruxelles',
      city: 'Bruxelles',
      country: 'Belgique',
      flag: '🇧🇪',
      role: 'Hub d’approvisionnement francophone pour le fret et le négoce européen.',
      services: ['Fret', 'Expédition de colis'],
      status: 'toConfirm',
      statusLabel: 'Relais — existence à confirmer',
    },
  ] satisfies DestinationItem[],

  // ---------- Parcours de commande ----------
  process: [
    { step: 1, title: 'Prise de contact', desc: 'Le client contacte HPP par téléphone, WhatsApp ou le formulaire de devis.' },
    { step: 2, title: 'Expression du besoin', desc: 'Origine, destination, marchandise, quantité, urgence et budget indicatif.' },
    { step: 3, title: 'Transmission des informations', desc: 'Caractéristiques de la marchandise et documents utiles transmis à HPP.' },
    { step: 4, title: 'Étude de la demande', desc: 'Analyse de faisabilité, réglementation et capacité logistique.' },
    { step: 5, title: 'Établissement du devis', desc: 'Devis détaillé : prestations, mode de transport, frais, durée estimative.' },
    { step: 6, title: 'Validation commerciale', desc: 'Commande confirmée et modalités de paiement convenues.' },
    { step: 7, title: 'Exécution de la prestation', desc: 'Achat/enlèvement, transport, dédouanement et livraison selon le mandat.' },
  ] satisfies ProcessStep[],

  // ---------- Ressources ----------
  brochure: {
    available: false,            // aucune brochure validée disponible
    path: '/brochure/HPP-brochure.pdf',
    status: 'toConfirm' as DataStatus,
    note: 'Brochure officielle en cours de validation. Aucun document non approuvé n’est publié.',
  },

  // ---------- Mentions légales ----------
  legal: {
    companyName: 'HPP Import-Export',
    legalName: null as string | null,          // raison sociale à confirmer
    legalNameStatus: 'toConfirm' as DataStatus,
    rc: null as string | null,                  // RCCM à confirmer
    nif: null as string | null,                 // NIF à confirmer
    idStatus: 'toConfirm' as DataStatus,
    confidentialityUrl: '/confidentialite',
    confidentialityStatus: 'toConfirm' as DataStatus,
    cgvUrl: null as string | null,
    cgvStatus: 'toConfirm' as DataStatus,
    note: 'Mentions légales, politique de confidentialité et conditions générales à finaliser avec un conseil juridique.',
  },

  // ---------- QR code & domaine ----------
  qr: {
    officialDomain: 'qr.hpph.net',
    officialUrl: 'https://qr.hpph.net',
    status: 'toConfirm' as DataStatus,
    note: 'Le QR code final pointe vers https://qr.hpph.net (URL officielle de production). DNS/HTTPS à finaliser.',
  },

  // ---------- Mesure d’audience ----------
  analytics: {
    enabled: true,
    trackEndpoint: '/api/track',
    // ID de conteneur externe (GTM / GA4) — laissé vide tant que non configuré
    gtmId: null as string | null,
    ga4Id: null as string | null,
    note: 'Mesure interne respectueuse de la vie privée (comptage agrégé des événements). Outils externes (GTM/GA4) configurables sans abonnement payant non autorisé.',
  },
} as const;

export type HppConfig = typeof hppConfig;
