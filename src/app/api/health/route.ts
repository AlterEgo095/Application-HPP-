import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { statfsSync } from 'fs'

export const dynamic = 'force-dynamic'

function diskFreeGB(): number {
  try {
    const s = statfsSync(process.env.HPP_DATA_DIR ?? '/')
    return Number(((s.bavail * s.bsize) / 1024 ** 3).toFixed(1))
  } catch {
    return -1
  }
}

export async function GET() {
  try {
    await db.$queryRawUnsafe('SELECT 1')
  } catch {
    return NextResponse.json({ status: 'degraded', db: 'down' }, { status: 503 })
  }
  let uploads = 'writable'
  try {
    const fs = await import('fs')
    const dir = process.env.HPP_UPLOAD_DIR ?? 'uploads'
    fs.writeFileSync(`${dir}/.healthcheck`, String(Date.now()))
    fs.unlinkSync(`${dir}/.healthcheck`)
  } catch {
    uploads = 'unwritable'
  }
  return NextResponse.json({
    status: 'ok',
    db: 'up',
    uploads,
    diskFreeGB: diskFreeGB(),
    version: process.env.HPP_APP_VERSION ?? 'dev',
    commit: process.env.HPP_COMMIT ?? 'local',
  })
}
