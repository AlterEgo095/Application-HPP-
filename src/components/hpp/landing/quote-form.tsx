"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { hppConfig } from "@/lib/hpp-config";

type Status = "idle" | "submitting" | "success" | "error";

interface Feedback {
  message: string;
  details?: string[];
}

const INITIAL_FORM = {
  name: "",
  contact: "",
  email: "",
  service: "",
  origin: "",
  destination: "",
  message: "",
  consent: false,
  website: "", // honeypot : doit rester vide
};

function flattenDetails(details: unknown): string[] | undefined {
  if (!details || typeof details !== "object") return undefined;
  const values = Object.values(details as Record<string, unknown>).flat();
  const strings = values.filter((v): v is string => typeof v === "string");
  return strings.length > 0 ? strings : undefined;
}

/**
 * Formulaire public de demande de devis — contrat API strict :
 * POST /api/public/quote-request
 * { name, contact, email?, service, origin?, destination?, message?, consent, website, elapsedMs }
 */
export function QuoteForm() {
  const [form, setForm] = useState(INITIAL_FORM);
  const [status, setStatus] = useState<Status>("idle");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const mountedAtRef = useRef<number>(Date.now());

  // Heure de montage (re-calibrée après hydratation) pour le contrôle anti-bot elapsedMs
  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  const update = <K extends keyof typeof INITIAL_FORM>(
    key: K,
    value: (typeof INITIAL_FORM)[K]
  ) => setForm((f) => ({ ...f, [key]: value }));

  function fail(message: string) {
    setStatus("error");
    setFeedback({ message });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "submitting") return;

    // Validation minimale côté client (le serveur revalide tout)
    if (form.name.trim().length < 2) {
      return fail("Veuillez indiquer votre nom complet.");
    }
    if (form.contact.trim().length < 5) {
      return fail("Veuillez indiquer un numéro de téléphone ou WhatsApp valide.");
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return fail("L'adresse e-mail saisie n'est pas valide.");
    }
    if (!form.service) {
      return fail("Veuillez sélectionner le service souhaité.");
    }
    if (!form.consent) {
      return fail("Votre consentement est requis pour envoyer la demande.");
    }

    setStatus("submitting");
    setFeedback(null);

    try {
      const response = await fetch("/api/public/quote-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          contact: form.contact.trim(),
          email: form.email.trim(),
          service: form.service,
          origin: form.origin.trim(),
          destination: form.destination.trim(),
          message: form.message.trim(),
          consent: form.consent,
          website: form.website,
          elapsedMs: Date.now() - mountedAtRef.current,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; reference?: string; message?: string; error?: string; details?: unknown }
        | null;

      if (response.ok && data?.ok && data.reference) {
        setReference(data.reference);
        setFeedback({
          message: data.message ?? "Demande transmise. Notre équipe vous contactera.",
        });
        setStatus("success");
        return;
      }

      if (response.status === 429) {
        setStatus("error");
        setFeedback({ message: "Trop de demandes, réessayez dans une minute." });
        return;
      }

      setStatus("error");
      setFeedback({
        message:
          data?.error ?? "Impossible d'envoyer la demande. Vérifiez votre connexion puis réessayez.",
        details: flattenDetails(data?.details),
      });
    } catch {
      setStatus("error");
      setFeedback({
        message: "Impossible d'envoyer la demande. Vérifiez votre connexion puis réessayez.",
      });
    }
  }

  function reset() {
    setForm(INITIAL_FORM);
    setStatus("idle");
    setFeedback(null);
    setReference(null);
    mountedAtRef.current = Date.now();
  }

  if (status === "success" && reference) {
    return (
      <div className="rounded-3xl border border-[#E2E8F0] bg-white p-8 text-center shadow-md">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-[#30A46C]/10 text-[#30A46C]">
          <CheckCircle2 className="size-7" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-bold text-[#0F172A]">Demande transmise</h2>
        <p className="mt-2 text-sm text-[#475569]">{feedback?.message}</p>
        <p className="mt-4 rounded-xl bg-[#F8FAFC] px-4 py-3 text-sm text-[#475569]">
          Votre référence de suivi :{" "}
          <span className="font-bold text-[#003087]">{reference}</span>
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-11 items-center justify-center rounded-full border border-[#E2E8F0] px-5 text-sm font-semibold text-[#0B5FFF] transition-all duration-200 hover:border-[#0B5FFF]/40 hover:bg-[#0B5FFF]/5 active:scale-[0.97]"
        >
          Faire une nouvelle demande
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-3xl border border-[#E2E8F0] bg-white p-6 shadow-md sm:p-8"
    >
      <h2 className="text-xl font-bold text-[#0F172A]">Demander un devis</h2>
      <p className="mt-1 text-sm text-[#475569]">
        Décrivez votre besoin : HPP étudie votre demande puis établit un devis détaillé.
      </p>

      {status === "error" && feedback && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/5 p-4 text-sm text-[#E5484D]"
        >
          <p className="font-semibold">{feedback.message}</p>
          {feedback.details && feedback.details.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {feedback.details.slice(0, 3).map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-5">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="quote-name">
              Nom complet <span className="text-[#E5484D]">*</span>
            </Label>
            <Input
              id="quote-name"
              name="name"
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              autoComplete="name"
              placeholder="Votre nom complet"
              maxLength={80}
              className="h-11 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quote-contact">
              Téléphone ou WhatsApp <span className="text-[#E5484D]">*</span>
            </Label>
            <Input
              id="quote-contact"
              name="contact"
              type="tel"
              value={form.contact}
              onChange={(e) => update("contact", e.target.value)}
              autoComplete="tel"
              placeholder="+243 8xx xxx xxx"
              maxLength={60}
              className="h-11 rounded-xl"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="quote-email">E-mail (optionnel)</Label>
            <Input
              id="quote-email"
              name="email"
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              autoComplete="email"
              placeholder="vous@exemple.com"
              maxLength={120}
              className="h-11 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quote-service">
              Service souhaité <span className="text-[#E5484D]">*</span>
            </Label>
            <Select value={form.service} onValueChange={(value) => update("service", value)}>
              <SelectTrigger id="quote-service" className="h-11 w-full rounded-xl">
                <SelectValue placeholder="Sélectionnez un service" />
              </SelectTrigger>
              <SelectContent>
                {hppConfig.services.map((service) => (
                  <SelectItem key={service.id} value={service.name}>
                    {service.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="quote-origin">Ville / origine (optionnel)</Label>
            <Input
              id="quote-origin"
              name="origin"
              value={form.origin}
              onChange={(e) => update("origin", e.target.value)}
              placeholder="Ex. Guangzhou, Dubaï"
              maxLength={80}
              className="h-11 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="quote-destination">Destination (optionnel)</Label>
            <Input
              id="quote-destination"
              name="destination"
              value={form.destination}
              onChange={(e) => update("destination", e.target.value)}
              placeholder="Ex. Kinshasa"
              maxLength={80}
              className="h-11 rounded-xl"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="quote-message">Message (optionnel)</Label>
          <Textarea
            id="quote-message"
            name="message"
            value={form.message}
            onChange={(e) => update("message", e.target.value)}
            placeholder="Marchandise, quantité, urgence, budget indicatif…"
            maxLength={2000}
            className="min-h-28 rounded-xl"
          />
        </div>

        {/* Honeypot anti-bot : champ masqué qui doit rester vide */}
        <div className="sr-only" aria-hidden="true">
          <Label htmlFor="quote-website">Site web</Label>
          <Input
            id="quote-website"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={form.website}
            onChange={(e) => update("website", e.target.value)}
            className="h-11 rounded-xl"
          />
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <input
            id="quote-consent"
            name="consent"
            type="checkbox"
            checked={form.consent}
            onChange={(e) => update("consent", e.target.checked)}
            className="mt-1 size-4 shrink-0 accent-[#0B5FFF]"
          />
          <Label
            htmlFor="quote-consent"
            className="text-sm font-normal leading-relaxed text-[#475569]"
          >
            J&apos;accepte que HPP utilise ces informations pour étudier ma demande.
          </Label>
        </div>

        <Button
          type="submit"
          disabled={status === "submitting"}
          className="h-12 w-full rounded-xl bg-[#0B5FFF] text-base font-semibold text-white shadow-sm transition-all duration-200 hover:bg-[#0052E0] active:scale-[0.97]"
        >
          {status === "submitting" ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Envoi en cours…
            </>
          ) : (
            <>
              <Send className="size-4" aria-hidden="true" />
              Envoyer ma demande
            </>
          )}
        </Button>

        <p className="text-center text-xs text-[#475569]">
          Vos informations sont utilisées uniquement pour étudier votre demande.
        </p>
      </div>
    </form>
  );
}
