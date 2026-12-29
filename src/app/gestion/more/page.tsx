'use client'

/** /gestion/more — comptes staff (ADMIN), notifications file, déconnexion. */
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  LogOut, Users, Mail, ShieldCheck, Loader2,
  Briefcase, ListChecks, Tag, Package, FileText, ScanLine, CalendarDays,
  ShoppingCart, Receipt, Banknote, FolderOpen, ShieldQuestion, MessageSquare,
  UserCog, ScrollText, Settings2, Server, BarChart3, LayoutTemplate, Bot,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SecuritySection } from '@/components/gestion/security-section'
import { api } from '@/lib/hpp-client'

interface StaffRow {
  id: string
  name: string
  email: string
  role: string
  isActive: boolean
  totpConfigured: boolean
}

export default function GestionMore() {
  const router = useRouter()
  const [staff, setStaff] = useState<StaffRow[] | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [busy, setBusy] = useState(false)
  // Phase 8D-3 (D-P8D-6=A) : carte « Assistant IA » — sonde RBAC GET /chat
  // (200 = ADMIN + COMMERCIAL · 403 OPERATIONS → carte masquée)
  const [assistantOk, setAssistantOk] = useState(false)

  useEffect(() => {
    api<{ items: StaffRow[] }>('/api/gestion/users')
      .then((d) => {
        setStaff(d.items)
        setIsAdmin(true)
      })
      .catch(() => setIsAdmin(false))
    api('/api/gestion/assistant/chat')
      .then(() => setAssistantOk(true))
      .catch(() => setAssistantOk(false))
  }, [])

  async function logout() {
    await api('/api/auth/gestion/logout', { method: 'POST' })
    router.push('/login')
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Plus</h1>

      {/* Accès rapides CRM Phase 2 */}
      <section className="grid grid-cols-3 gap-2.5">
        <Link href="/gestion/my-clients" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <Briefcase className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Portefeuille</span>
        </Link>
        <Link href="/gestion/followups" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <ListChecks className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Mes tâches</span>
        </Link>
        <Link href="/gestion/more/tags" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <Tag className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Tags</span>
        </Link>
        <Link href="/gestion/shipments" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <Package className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Colis</span>
        </Link>
        <Link href="/gestion/quotes" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <FileText className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Devis</span>
        </Link>
        <Link href="/gestion/scan" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <ScanLine className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Scan</span>
        </Link>
        <Link href="/gestion/orders" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <ShoppingCart className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Commandes</span>
        </Link>
        <Link href="/gestion/invoices" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <Receipt className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Factures</span>
        </Link>
        <Link href="/gestion/payments" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <Banknote className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Paiements</span>
        </Link>
        <Link href="/gestion/documents" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <FolderOpen className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Documents</span>
        </Link>
        <Link href="/gestion/claims" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <ShieldQuestion className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Réclamations</span>
        </Link>
        <Link href="/gestion/messages" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <MessageSquare className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Messages</span>
        </Link>
        <Link href="/gestion/calendar" data-testid="more-link-calendar" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
          <CalendarDays className="h-5 w-5 text-[#0B5FFF]" />
          <span className="text-xs font-semibold text-slate-800">Calendrier</span>
        </Link>
        {assistantOk && (
          <Link href="/gestion/assistant" data-testid="more-link-assistant" className="flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200">
            <Bot className="h-5 w-5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Assistant IA</span>
          </Link>
        )}
      </section>

      {/* Phase 7.5 : Administration (ADMIN) + Rapports (ADMIN + COMMERCIAL) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="more-admin-section">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <UserCog className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Administration
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <Link href="/gestion/more/users" data-testid="more-link-users" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <Users className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Équipe</span>
            <span className="text-[10px] text-slate-400">Comptes, sessions, resets</span>
          </Link>
          <Link href="/gestion/audit" data-testid="more-link-audit" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <ScrollText className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Journal d'audit</span>
            <span className="text-[10px] text-slate-400">Toutes les actions</span>
          </Link>
          <Link href="/gestion/more/settings" data-testid="more-link-settings" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <Settings2 className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Configuration</span>
            <span className="text-[10px] text-slate-400">NIF, RCCM, paiements…</span>
          </Link>
          <Link href="/gestion/more/templates" data-testid="more-link-templates" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <LayoutTemplate className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Modèles</span>
            <span className="text-[10px] text-slate-400">Signature, en-têtes, devis/factures</span>
          </Link>
          <Link href="/gestion/more/system" data-testid="more-link-system" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <Server className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Système</span>
            <span className="text-[10px] text-slate-400">Santé, cron, backup</span>
          </Link>
          <Link href="/gestion/reports" data-testid="more-link-reports" className="flex flex-col items-start gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 transition-transform active:scale-[0.98] hover:ring-[#0B5FFF]">
            <BarChart3 className="h-4.5 w-4.5 text-[#0B5FFF]" />
            <span className="text-xs font-semibold text-slate-800">Rapports</span>
            <span className="text-[10px] text-slate-400">Revenus, clients, colis</span>
          </Link>
        </div>
      </section>

      {/* W-7 : Sécurité (mot de passe self-service + déconnexion globale) */}
      <SecuritySection />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <Mail className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Notifications email
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Les emails sont mis en file en base (statut PENDING) — l&apos;envoi SMTP sera activé quand les credentials Brevo/Resend seront fournis.
        </p>
      </section>

      {isAdmin && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold text-slate-900">
              <Users className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Équipe (aperçu)
            </h2>
            <Link href="/gestion/more/users" className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#0B5FFF] hover:bg-blue-50">
              Gérer →
            </Link>
          </div>
          {staff === null ? (
            <p className="mt-2 text-sm text-slate-500">Chargement…</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {staff.map((s) => (
                <li key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{s.name}</p>
                    <p className="text-xs text-slate-500">{s.email}</p>
                  </div>
                  <div className="text-right">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">{s.role}</span>
                    <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                      <ShieldCheck className={`h-3 w-3 ${s.totpConfigured ? 'text-green-600' : 'text-amber-500'}`} aria-hidden />
                      {s.totpConfigured ? 'TOTP actif' : 'TOTP à configurer'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Button onClick={logout} variant="outline" className="w-full rounded-xl border-red-200 text-red-700 hover:bg-red-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
        Se déconnecter
      </Button>
    </div>
  )
}
