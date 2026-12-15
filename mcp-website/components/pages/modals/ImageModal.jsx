"use client"

import { motion } from "framer-motion"
import { X, Download, ChevronLeft, ChevronRight } from "lucide-react"
import { useState, useEffect, useRef } from "react"
import NextImage from "next/image"
import "./image-modal.css"

// onPrev / onNext are optional: without them the dialog shows a single photo.
const ImageModal = ({ imageUrl, onClose, onDownload, onPrev, onNext, position }) => {
  const [imageLoaded, setImageLoaded] = useState(false)
  const [isFullSize, setIsFullSize] = useState(false)
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const handlersRef = useRef({})
  handlersRef.current = { onClose, onPrev, onNext }

  useEffect(() => {
    setImageLoaded(false)
    if (!imageUrl) {
      setImageLoaded(true)
      return
    }
    try {
      const ImgCtor = typeof window !== "undefined" ? window.Image : null
      if (!ImgCtor) {
        setImageLoaded(true)
        return
      }
      const img = new ImgCtor()
      img.onload = () => setImageLoaded(true)
      img.onerror = () => setImageLoaded(true)
      img.src = imageUrl
    } catch {
      setImageLoaded(true)
    }
  }, [imageUrl])

  // Keyboard: Escape closes, arrows browse, Tab stays inside the dialog.
  // Focus moves in on open and goes back to the photo that opened it.
  useEffect(() => {
    const opener = typeof document !== "undefined" ? document.activeElement : null
    closeRef.current?.focus()

    const onKeyDown = (e) => {
      const { onClose: close, onPrev: prev, onNext: next } = handlersRef.current
      if (e.key === "Escape") {
        e.preventDefault()
        close?.()
      } else if (e.key === "ArrowLeft" && prev) {
        e.preventDefault()
        prev()
      } else if (e.key === "ArrowRight" && next) {
        e.preventDefault()
        next()
      } else if (e.key === "Tab" && dialogRef.current) {
        const items = [...dialogRef.current.querySelectorAll("button")].filter((b) => !b.disabled)
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        } else if (!dialogRef.current.contains(document.activeElement)) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus()
    }
  }, [])

  // Backdrop click closes; clicks on controls or on the visible photo do not.
  // The <img> fills the stage (object-fit: contain), so test the drawn photo rect.
  const handleBackdropClick = (e) => {
    const t = e.target
    if (t.closest && t.closest("button")) return
    if (t.tagName === "IMG" && t.naturalWidth && t.naturalHeight) {
      const box = t.getBoundingClientRect()
      const scale = Math.min(box.width / t.naturalWidth, box.height / t.naturalHeight)
      const w = t.naturalWidth * scale
      const h = t.naturalHeight * scale
      const left = box.left + (box.width - w) / 2
      const top = box.top + (box.height - h) / 2
      if (e.clientX >= left && e.clientX <= left + w && e.clientY >= top && e.clientY <= top + h) return
    }
    onClose?.()
  }

  return (
    <motion.div
      ref={dialogRef}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="phm"
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      onClick={handleBackdropClick}
    >
      <div className="phm-stage">
        {imageLoaded ? (
          <NextImage
            src={imageUrl || "/placeholder.svg"}
            alt="Event photo"
            fill
            sizes="100vw"
            className="phm-img"
            quality={isFullSize ? 100 : 75}
          />
        ) : (
          <div className="phm-spin" role="status" aria-label="Loading photo" />
        )}
      </div>

      <div className="phm-bar">
        {position ? <span className="phm-count" aria-live="polite">{position}</span> : <span />}
        <button ref={closeRef} type="button" className="phm-btn" onClick={onClose} aria-label="Close photo">
          <X size={24} aria-hidden="true" />
        </button>
      </div>

      {onPrev && (
        <button
          type="button"
          className="phm-btn phm-nav phm-prev"
          onClick={(e) => { e.stopPropagation(); onPrev() }}
          aria-label="Previous photo"
        >
          <ChevronLeft size={28} aria-hidden="true" />
        </button>
      )}
      {onNext && (
        <button
          type="button"
          className="phm-btn phm-nav phm-next"
          onClick={(e) => { e.stopPropagation(); onNext() }}
          aria-label="Next photo"
        >
          <ChevronRight size={28} aria-hidden="true" />
        </button>
      )}

      <div className="phm-foot">
        <button type="button" className="phm-btn phm-dl" onClick={onDownload}>
          <Download size={22} aria-hidden="true" />
          <span>Download Original</span>
        </button>
      </div>
    </motion.div>
  )
}

export default ImageModal
