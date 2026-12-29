/** Nettoyage de la DB de test dans le bon ordre des FK (User ↔ Client circulaires). */
import { db } from '@/lib/db'

export async function cleanupDb() {
  // 1. Libère les FK circulaires
  await db.user.updateMany({ data: { clientId: null } })
  await db.client.updateMany({ data: { assignedToUserId: null, archivedBy: null } })
  // 2. Entités métier dépendant de Client
  await db.clientMergeLog.deleteMany()
  await db.clientTag.deleteMany()
  // Phase 8G : satellites des notes (RESTRICT sur User) — à purger avant les notes
  await db.noteReaction.deleteMany()
  await db.noteComment.deleteMany()
  await db.clientNote.deleteMany()
  await db.followUp.deleteMany()
  // Phase 8B : conteneurs (GroupMember est RESTRICT sur Shipment)
  await db.groupMember.deleteMany()
  await db.containerGroup.deleteMany()
  await db.container.deleteMany()
  await db.shipmentEvent.deleteMany()
  await db.shipment.deleteMany()
  await db.document.deleteMany()
  await db.payment.deleteMany()
  await db.claim.deleteMany()
  await db.quote.deleteMany()
  await db.order.deleteMany()
  await db.invoice.deleteMany()
  await db.message.deleteMany()
  await db.messageThread.deleteMany()
  await db.notification.deleteMany()
  await db.quoteRequest.deleteMany()
  // 3. Satellites dépendant de User
  await db.auditLog.updateMany({ data: { actorId: null } })
  await db.auditLog.deleteMany()
  // Phase 8D-8I : satellites User/Client ajoutés après 8C (sinon FK RESTRICT bloque user.deleteMany)
  await db.userConsent.deleteMany()
  await db.savedRecipientList.deleteMany()
  await db.massMessage.deleteMany()
  await db.emailLog.deleteMany()
  await db.textVersion.deleteMany()
  await db.textTemplate.deleteMany()
  await db.customFieldValue.deleteMany()
  await db.customFieldDefinition.deleteMany()
  await db.pushSubscription.deleteMany()
  await db.refreshToken.deleteMany()
  await db.webAuthnCredential.deleteMany()
  await db.webAuthnChallenge.deleteMany()
  // 4. Compteurs de séquence — remise à zéro (numérotation reproductible en test)
  await db.sequenceCounter.deleteMany()
  // Phase 7.5 : configuration entreprise
  await db.companyConfig.deleteMany()
  // Phase 8A : templates / signatures / en-têtes de documents
  await db.documentTemplate.deleteMany()
  await db.documentSignature.deleteMany()
  await db.documentHeader.deleteMany()
  // 5. Racines
  await db.client.deleteMany()
  await db.user.deleteMany()
}
