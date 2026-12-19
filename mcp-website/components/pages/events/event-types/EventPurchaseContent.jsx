"use client"

import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, Loader2, Tag, X } from "lucide-react"
import Link from "next/link"

import PaymentBlockedWarning from "@/components/warnings/PaymentBlockedWarning"
import QuantitySelector from "@/components/pages/events/QuantitySelector"
import ParticipantsInfoPanel from "@/components/pages/events/ParticipantsInfoPanel"
import { PayPalSection } from "@/components/pages/events/PayPalSection"
import ParticipantsModal from "@/components/pages/events/modals/ParticipantsModal"
import { SelectParticipants } from "@/components/pages/events/SelectParticipants"
import { resolvePurchaseMode, PURCHASE_MODES, EVENT_STATUSES } from "@/config/events-utils"
import { validateDiscountCode } from "@/services/discountCodes"

const splitLines = (txt = "") =>
  String(txt).replace(/\\n/g, "\n").split("\n").filter((l) => l.trim().length)

const isEventEnded = (event) => (event?.status || EVENT_STATUSES.ACTIVE) === EVENT_STATUSES.ENDED
const isEventComingSoon = (event) => (event?.status || EVENT_STATUSES.ACTIVE) === EVENT_STATUSES.COMING_SOON

const MODE_COPY = {
  [PURCHASE_MODES.PUBLIC]: "L'evento è aperto a tutti i soci e alle nuove richieste di tesseramento.",
  [PURCHASE_MODES.ONLY_ALREADY_REGISTERED_MEMBERS]:
    "Accesso riservato ai membri già registrati. Inserisci i dati con cui risulti tesserato.",
  [PURCHASE_MODES.ONLY_MEMBERS]:
    "Se un partecipante non è ancora membro, il tesseramento verrà attivato automaticamente con l'acquisto.",
  [PURCHASE_MODES.ON_REQUEST]:
    "Questo evento richiede l'approvazione dello staff. Invia la tua richiesta per ricevere istruzioni.",
}

export default function EventPurchaseContent({ id, event, settings, membershipPrice }) {
  const [quantity, setQuantity] = useState(1)
  const [participants, setParticipants] = useState([])
  const [modalOpen, setModalOpen] = useState(false)
  const [formComplete, setFormComplete] = useState(false)
  const [newsletterConsent, setNewsletterConsent] = useState(true)
  const [eventMeta, setEventMeta] = useState({ nonMembers: [] })
  const [discountOpen, setDiscountOpen] = useState(false)
  const [discountCode, setDiscountCode] = useState("")
  const [discountStatus, setDiscountStatus] = useState("idle")
  const [discountCodeId, setDiscountCodeId] = useState(null)
  const [discountAmount, setDiscountAmount] = useState(null)
  const [finalPrice, setFinalPrice] = useState(null)
  const [errorMessage, setErrorMessage] = useState(null)

  const purchaseMode = resolvePurchaseMode(event)
  const isEnded = isEventEnded(event)
  const isComingSoon = isEventComingSoon(event)
  const paymentBlocked = Boolean(settings?.payment_blocked)
  const iban = settings?.company_iban || ""
  const intestatario = settings?.company_intestatario || ""
  const isOnRequest = purchaseMode === PURCHASE_MODES.ON_REQUEST
  const membershipIncluded = purchaseMode === PURCHASE_MODES.ONLY_MEMBERS

  const cart = useMemo(() => {
    const price = typeof event?.price === "number" ? event.price : 0
    const fee = typeof event?.fee === "number" ? event.fee : 0
    const effectivePrice = discountStatus === "valid" && typeof finalPrice === "number" ? finalPrice : price
    const participantsPayload = newsletterConsent
      ? participants.map((p) => ({ ...p, newsletterConsent: true }))
      : participants
    const payload = {
      eventId: event?.id,
      quantity,
      participants: participantsPayload,
      price: effectivePrice,
      fee,
      total: (effectivePrice + fee) * quantity,
      eventMeta,
      purchaseMode,
    }
    if (discountStatus === "valid" && discountCode) {
      payload.discountCode = discountCode
    }
    return payload
  }, [quantity, participants, event, newsletterConsent, eventMeta, purchaseMode, discountStatus, finalPrice, discountCode, discountCodeId, discountAmount])

  const clearDiscount = (message = null) => {
    setDiscountStatus(message ? "invalid" : "idle")
    setDiscountCodeId(null)
    setDiscountAmount(null)
    setFinalPrice(null)
    setErrorMessage(message)
  }

  useEffect(() => {
    if (discountStatus === "valid" && quantity !== 1) {
      clearDiscount("Codice sconto rimosso — modifica il numero di partecipanti")
    }
  }, [quantity, discountStatus])

  const handleApplyDiscount = async () => {
    const code = discountCode.trim().toUpperCase()
    setDiscountCode(code)
    setErrorMessage(null)

    if (!code) {
      clearDiscount("Inserisci un codice sconto")
      return
    }
    if (quantity !== 1) {
      clearDiscount("Il codice sconto è valido solo per acquisti singoli")
      return
    }

    const payerEmail = participants?.[0]?.email
    if (!payerEmail) {
      clearDiscount("Completa i dati del partecipante prima di applicare il codice")
      return
    }

    setDiscountStatus("loading")
    const result = await validateDiscountCode({
      eventId: event?.id,
      code,
      participantsCount: quantity,
      payerEmail,
    })

    if (!result?.valid) {
      clearDiscount(result?.errorMessage || result?.error_message || "Codice sconto non valido")
      return
    }

    setDiscountStatus("valid")
    setDiscountCodeId(result.discountCodeId || result.discount_code_id || null)
    setDiscountAmount(Number(result.discountAmount ?? result.discount_amount ?? 0))
    setFinalPrice(Number(result.finalPrice ?? result.final_price ?? 0))
    setErrorMessage(null)
  }

  if (!event) {
    return (
      <section className="c-orange evp evp-loading">
        <Loader2 style={{ width: 24, height: 24, color: "var(--ink)" }} className="animate-spin" />
      </section>
    )
  }

  return (
    <section className="c-orange evp" id="tickets">
      <div className="evp-grid">
        <div className="evp-aside">
          {/* Section label */}
          <h2 className="d evp-title">Acquista</h2>

          {/* Mode info */}
          {MODE_COPY[purchaseMode] && !isEnded && !isComingSoon && (
            <p className="evp-lead">{MODE_COPY[purchaseMode]}</p>
          )}

          {/* Statuto */}
          <a
            href="https://drive.google.com/file/d/1IABjzNtUon0Ti32iJMxQdSPkLa4GcdKN/view"
            target="_blank"
            rel="noopener noreferrer"
            className="evp-statuto"
            onMouseEnter={e => e.currentTarget.style.color = "rgba(245,243,239,0.6)"}
            onMouseLeave={e => e.currentTarget.style.color = "rgba(245,243,239,0.3)"}
          >Statuto dell'associazione ↗</a>

          {/* Price display */}
          {!isEnded && !isComingSoon && !isOnRequest && (
            <PriceBlock event={event} membershipPrice={membershipPrice} membershipIncluded={membershipIncluded} quantity={quantity} />
          )}
        </div>

        <div className="evp-main">
        {/* States */}
        {isComingSoon ? (
          <div className="evp-state">
            <p className="evp-kicker">Coming Soon</p>
            <p className="evp-msg">Le iscrizioni per questo evento non sono ancora aperte.</p>
          </div>
        ) : isEnded ? (
          <div className="evp-state">
            <p className="evp-msg">Evento concluso</p>
            {event.photosReady && (
              <Link
                href={`/events-foto/${event.slug}`}
                className="btn fill"
              >Guarda le foto →</Link>
            )}
          </div>
        ) : isOnRequest ? (
          <div className="evp-state evp-request">
            <p className="evp-kicker">Evento su richiesta</p>
            <p className="evp-msg">
              Invia una mail a{" "}
              <a
                href="mailto:info@musicconnectingpeople.org"
                className="evp-link"
              >info@musicconnectingpeople.org</a>
              {" "}indicando nome, cognome e motivo dell'interesse.
            </p>
          </div>
        ) : paymentBlocked ? (
          <PaymentBlockedWarning price={event.price ?? 18} iban={iban} intestatario={intestatario} />
        ) : (
          <>
            <QuantitySelector
              quantity={quantity}
              setQuantity={formComplete ? () => {} : setQuantity}
              disabled={formComplete}
            />

            <ParticipantsInfoPanel event={event} purchaseMode={purchaseMode} />

            {formComplete && participants.length === quantity ? (
              <>
                <SelectParticipants
                  participants={participants}
                  onEdit={() => {
                    // Torna al passo dei dati: il pagamento resta nascosto finché non si conferma di nuovo.
                    setFormComplete(false)
                    setParticipants([])
                    setModalOpen(true)
                  }}
                />

                <div className="evp-consent-wrap">
                  <label className="evp-consent">
                    <input
                      type="checkbox"
                      checked={newsletterConsent}
                      onChange={(e) => setNewsletterConsent(e.target.checked)}
                    />
                    <span>
                      Acconsento a ricevere comunicazioni promozionali via email, come descritto nella nostra{" "}
                      <a
                        href="https://www.iubenda.com/privacy-policy/78147975"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="evp-link"
                      >informativa sulla privacy</a>.
                    </span>
                  </label>
                </div>

                <div className="evp-pay-wrap">
                  <DiscountCodePanel
                    open={discountOpen}
                    onToggle={() => setDiscountOpen((value) => !value)}
                    code={discountCode}
                    onCodeChange={(value) => {
                      setDiscountCode(value.toUpperCase())
                      if (discountStatus === "valid") clearDiscount()
                    }}
                    status={discountStatus}
                    errorMessage={errorMessage}
                    discountAmount={discountAmount}
                    onApply={handleApplyDiscount}
                    onRemove={() => {
                      setDiscountCode("")
                      clearDiscount()
                    }}
                  />
                  <PayPalSection event={event} cart={cart} purchaseMode={purchaseMode} />
                </div>
              </>
            ) : (
              <ProceedButton onClick={() => setModalOpen(true)} />
            )}
          </>
        )}
        </div>
      </div>

      {!paymentBlocked && !isOnRequest && !isComingSoon && !isEnded && (
        <ParticipantsModal
          open={modalOpen}
          onOpenChange={setModalOpen}
          quantity={quantity}
          event={{ ...event, purchase_mode: purchaseMode }}
          eventMeta={eventMeta}
          onEventMetaChange={setEventMeta}
          onSubmit={(data) => {
            if (Array.isArray(data)) {
              setParticipants(data)
              setEventMeta((prev) => prev ?? { nonMembers: [] })
            } else if (data && Array.isArray(data.participants)) {
              setParticipants(data.participants)
              setEventMeta(data.eventMeta ?? { nonMembers: [] })
            } else {
              setEventMeta((prev) => prev ?? { nonMembers: [] })
            }
            setFormComplete(true)
          }}
        />
      )}
    </section>
  )
}

function formatEuro(value) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(Number(value || 0))
}

function DiscountCodePanel({
  open,
  onToggle,
  code,
  onCodeChange,
  status,
  errorMessage,
  discountAmount,
  onApply,
  onRemove,
}) {
  const isLoading = status === "loading"
  const isValid = status === "valid"
  const isInvalid = status === "invalid" && errorMessage

  return (
    <div className="evp-discount">
      <button
        type="button"
        onClick={onToggle}
        className="evp-discount-toggle"
        aria-expanded={open}
      >
        <span className="evp-discount-label">
          <Tag style={{ width: 15, height: 15 }} />
          Hai un codice sconto?
        </span>
        <span className="evp-discount-sign">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <div className="evp-discount-body">
          <label htmlFor="discount-code" className="evp-label">Codice sconto</label>
          <div className="evp-discount-row">
            <input
              id="discount-code"
              value={code}
              onChange={(event) => onCodeChange(event.target.value)}
              placeholder="CODICE"
              disabled={isLoading || isValid}
              className="evp-discount-input"
            />
            {isValid ? (
              <button
                type="button"
                onClick={onRemove}
                aria-label="Rimuovi codice sconto"
                className="btn evp-discount-btn"
              >
                <X style={{ width: 17, height: 17 }} />
              </button>
            ) : (
              <button
                type="button"
                onClick={onApply}
                disabled={isLoading}
                className="btn fill evp-discount-btn"
              >
                {isLoading ? <Loader2 style={{ width: 16, height: 16 }} className="animate-spin" /> : "Applica"}
              </button>
            )}
          </div>

          {isValid && (
            <div className="evp-discount-ok">
              <CheckCircle2 style={{ width: 16, height: 16 }} />
              <span>Codice {code} applicato — −{formatEuro(discountAmount)}</span>
            </div>
          )}

          {isInvalid && (
            <p className="evp-discount-err">
              {errorMessage}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function PriceBlock({ event, membershipPrice, membershipIncluded, quantity }) {
  const price = typeof event?.price === "number" ? event.price : 0
  const fee = typeof event?.fee === "number" ? event.fee : 0
  const total = (price + fee) * quantity

  if (price === 0 && fee === 0) return null

  return (
    <div className="evp-price">
      {/* Membership badge */}
      {membershipIncluded && (
        <p className="evp-kicker">Tessera MCP inclusa per i nuovi soci</p>
      )}

      {/* Base price row */}
      <div className="evp-row">
        <span className="evp-row-label">Quota di partecipazione</span>
        <span className="evp-row-value big">€ {price.toFixed(2).replace(".", ",")}</span>
      </div>

      {/* Fee row */}
      {fee > 0 && (
        <div className="evp-row">
          <span className="evp-row-label">Commissione</span>
          <span className="evp-row-value">+ € {fee.toFixed(2).replace(".", ",")}</span>
        </div>
      )}

      {/* Total when quantity > 1 */}
      {quantity > 1 && (
        <div className="evp-row total">
          <span className="evp-row-label">Totale ({quantity} persone)</span>
          <span className="evp-row-value big">€ {total.toFixed(2).replace(".", ",")}</span>
        </div>
      )}

      {/* Membership note */}
      {membershipIncluded && membershipPrice != null && (
        <p className="evp-note">
          Tessera associativa annuale (€ {membershipPrice}/anno) inclusa nel prezzo.
        </p>
      )}
    </div>
  )
}

function ProceedButton({ onClick }) {
  const [hov, setHov] = useState(false)
  return (
    <div className="evp-proceed">
      <button
        onClick={onClick}
        onMouseEnter={() => setHov(true)}
        onMouseLeave={() => setHov(false)}
        className={`btn fill evp-proceed-btn${hov ? " is-hov" : ""}`}
      >Procedi con i dati dei partecipanti →</button>
    </div>
  )
}
