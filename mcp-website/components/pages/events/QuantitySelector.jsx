"use client"

const MAX_TICKETS = parseInt(process.env.NEXT_PUBLIC_MAX_TICKETS || "5")

export default function QuantitySelector({ quantity, setQuantity, disabled = false }) {
  const handleQuantityChange = (e) => {
    const value = Number.parseInt(e.target.value)
    if (!isNaN(value) && value >= 1 && value <= MAX_TICKETS) {
      setQuantity(value)
    }
  }

  return (
    <div className="evp-qty">
      <label htmlFor="quantity" className="evp-label">
        Partecipanti
      </label>
      <div className="evp-qty-row">
        <button
          type="button"
          onClick={() => quantity > 1 && setQuantity(quantity - 1)}
          disabled={quantity <= 1 || disabled}
          aria-label="Diminuisci partecipanti"
          className="evp-qty-btn"
        >
          -
        </button>
        <input
          id="quantity"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={quantity}
          disabled={disabled}
          onChange={handleQuantityChange}
          className="evp-qty-input"
        />
        <button
          type="button"
          onClick={() => quantity < MAX_TICKETS && setQuantity(quantity + 1)}
          disabled={quantity >= MAX_TICKETS || disabled}
          aria-label="Aumenta partecipanti"
          className="evp-qty-btn"
        >
          +
        </button>
      </div>
      <p className="evp-hint">
        Massimo {MAX_TICKETS} partecipanti per acquisto.
      </p>
    </div>
  )
}
