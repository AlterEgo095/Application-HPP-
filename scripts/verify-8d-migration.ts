/** Vérif migration 8D : FTS garde + intégrité + table/index/colonnes — pattern 8G. */
import { PrismaClient } from '@prisma/client'
async function main() {
  const url = process.env.DB_URL!
  const db = new PrismaClient({ datasources: { db: { url } } })
  const fts = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM clients_fts`)
  const integ = await db.$queryRawUnsafe<Record<string, string>[]>(`PRAGMA integrity_check`)
  const uc = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='UserConsent'`)
  const idx = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM sqlite_master WHERE type='index' AND name LIKE 'UserConsent%'`)
  const cols = await db.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM pragma_table_info('User')`)
  const n = (rows: unknown) => {
    const arr = rows as { c: bigint }[] | undefined
    return Number(arr?.[0]?.c ?? 0)
  }
  console.log(`DB=${url.split('/').pop()} | FTS=${n(fts)} | integrity=${integ[0].integrity_check} | UserConsent=${n(uc)}/1 | idx=${n(idx)}/3 | cols8D=${cols.filter(c=>['whatsappNumber','deviceModel','deviceOs','lastKnownLocation','lastKnownIp'].includes(c.name)).length}/5`)
  await db.$disconnect()
}
void main()
