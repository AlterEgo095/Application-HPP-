/**
 * Coordonnées légales HPP pour les documents commerciaux (devis + factures).
 * Source : hppConfig.legal (status 'toConfirm' tant que la direction n'a pas fourni
 * NIF / RCCM / raison sociale — voir BLOCKERS.md B-7).
 * ⚠️ Conformité légale : une facture émise sans NIF/RCCM réels reste à compléter —
 * le PDF affiche explicitement « À confirmer » (jamais une valeur inventée).
 */
import { hppConfig } from './hpp-config'

export const HPP_COMPANY = {
  name: hppConfig.legal.legalName ?? hppConfig.legal.companyName,
  address: 'Kinshasa, République Démocratique du Congo',
  nif: hppConfig.legal.nif ?? 'À confirmer',
  rccm: hppConfig.legal.rc ?? 'À confirmer',
  phone: '+243 813 365 787', // téléphone confirmé (hppConfig.contact)
  email: 'contact@hpph.net', // à confirmer — canal officiel hpph.net
  website: 'hpph.net',
  paymentMethods: ['M-Pesa', 'Orange Money', 'Airtel Money', 'Virement bancaire', 'Espèces'],
  cgv:
    'Validité : sous réserve de disponibilité. Paiement : selon modalités indiquées sur la facture. ' +
    'Les marchandises importées restent la propriété de HPP jusqu\u2019au paiement intégral (réserve de propriété). ' +
    'Litiges : compétence des tribunaux de Kinshasa.',
} as const
