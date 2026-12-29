require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const SECRET = 'KBZWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const db = new PrismaClient()
db.user.update({
  where: { email: 'commercial@hpph.net' },
  data: { totpSecret: SECRET, backupCodes: null },
})
  .then(() => console.log('TOTP secret posé'))
  .catch((e) => { console.error(e.message); process.exit(1) })
  .finally(() => db.$disconnect())
