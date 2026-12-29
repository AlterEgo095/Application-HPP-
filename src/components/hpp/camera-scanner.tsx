'use client'

/**
 * CameraScanner (Phase 4) — scan QR : getUserMedia + BarcodeDetector (natif,
 * Android Chrome) avec fallback jsQR (Safari/Firefox, chunk dynamique).
 * Détection → callback avec la référence extraite. Cible latence < 1 s.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }

export function CameraScanner({
  onDetect,
  onClose,
}: {
  onDetect: (reference: string) => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'native' | 'jsqr' | null>(null)

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  const handlePayload = useCallback(
    (raw: string) => {
      // Le QR encode le trackingId (TRK-...) ou le numéro EXP/HPP — on passe brut, l'API résout
      const ref = raw.trim()
      if (ref) {
        stop()
        onDetect(ref)
      }
    },
    [onDetect, stop],
  )

  useEffect(() => {
    let cancelled = false
    let jsqrModule: { jsQR: (...args: unknown[]) => { data: string } | null } | null = null

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()

        // BarcodeDetector natif si dispo (Chrome/Android)
        const BD = (window as unknown as { BarcodeDetector?: new (opts?: { formats?: string[] }) => Detector })
          .BarcodeDetector
        if (BD) {
          const detector = new BD({ formats: ['qr_code'] })
          setMode('native')
          const tick = async () => {
            if (cancelled || !videoRef.current) return
            try {
              const codes = await detector.detect(videoRef.current)
              if (codes.length > 0) handlePayload(codes[0].rawValue)
            } catch {
              /* frame ratée — continue */
            }
            rafRef.current = requestAnimationFrame(tick)
          }
          rafRef.current = requestAnimationFrame(tick)
        } else {
          // fallback jsQR (dynamique — hors du bundle principal)
          const mod = await import('jsqr')
          jsqrModule = { jsQR: mod.default as never }
          setMode('jsqr')
          const tick = () => {
            if (cancelled) return
            const video = videoRef.current
            const canvas = canvasRef.current
            if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth
              canvas.height = video.videoHeight
              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
                const code = jsqrModule?.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' }) as
                  | { data: string }
                  | null
                if (code?.data) handlePayload(code.data)
              }
            }
            rafRef.current = requestAnimationFrame(tick)
          }
          rafRef.current = requestAnimationFrame(tick)
        }
      } catch {
        if (!cancelled) setError("Accès caméra refusé ou indisponible. Saisissez le code manuellement.")
      }
    }

    void start()
    return () => {
      cancelled = true
      stop()
    }
  }, [handlePayload, stop])

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Scanner QR">
      <div className="flex items-center justify-between p-4 text-white">
        <span className="text-sm font-semibold">Scanner un colis</span>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Fermer le scanner">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" aria-label="Flux caméra" />
        <canvas ref={canvasRef} className="hidden" aria-hidden />
        {/* cadre de scan */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-56 w-56 rounded-3xl border-4 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]" />
        </div>
        {mode && (
          <p className="absolute bottom-4 left-0 right-0 text-center text-xs text-white/70">
            {mode === 'native' ? 'Scan natif actif' : 'Scan jsQR actif'} — visez l&apos;étiquette QR
          </p>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center">
            <div className="space-y-3">
              <Camera className="mx-auto h-8 w-8 text-white/60" aria-hidden />
              <p className="text-sm text-white">{error}</p>
              <Button type="button" variant="secondary" onClick={onClose} className="rounded-xl">
                Fermer
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
