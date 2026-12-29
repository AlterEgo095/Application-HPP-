/** Accès à la lib serveur web-push (hpp-push.ts) depuis le process de test. */
process.env.DATABASE_URL = 'file:/home/z/my-project/db/custom.db'

import { sendPushToUser } from '@/lib/hpp-push'
import * as webpushLib from 'web-push'

export const webpush = webpushLib
export const pushModule = { sendPushToUser }
