"use client"

import { useState, useMemo, useCallback, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { MasonryGallery } from "@/components/pages/pictures/MasonGallery"
import ImageModal from "@/components/pages/modals/ImageModal"
import "../photos.css"

function formatDate(dateString) {
  try {
    const [day, month, year] = (dateString || "").split("-").map(Number)
    return `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${year}`
  } catch {
    return dateString || ""
  }
}

function NavButton({ href, label, disabled, aria }) {
  if (disabled) {
    return <span className="btn phd-nav is-disabled" aria-disabled="true">{label}</span>
  }
  return (
    <Link className="btn phd-nav" href={href} prefetch={false} aria-label={aria}>{label}</Link>
  )
}

export function EventContent({
  initialEvent = null,
  pageImages = [],
  pageSize = 16,
  totalLength = 0,
  currentPage = 1,
  slug,
}) {
  const [event] = useState(initialEvent)
  const [selectedImage, setSelectedImage] = useState(null)
  const images = useMemo(() => pageImages || [], [pageImages])
  const router = useRouter()
  const prefetchedPagesRef = useRef(new Set())

  const totalPages = Math.max(1, Math.ceil((totalLength || 0) / pageSize))
  const canPrev = currentPage > 1
  const canNext = currentPage < totalPages
  const basePath = slug ? `/events-foto/${slug}` : ""
  const pageHref = useCallback((page) => (page <= 1 ? basePath : `${basePath}?page=${page}`), [basePath])

  const prefetchNextPage = useCallback(() => {
    if (!canNext || !slug || typeof window === "undefined") return

    const nextPage = currentPage + 1
    const key = `${basePath || event?.slug || "event"}:${nextPage}`
    if (prefetchedPagesRef.current.has(key)) return
    prefetchedPagesRef.current.add(key)

    const nextHref = pageHref(nextPage)
    router.prefetch(nextHref)

    const preloadNextImages = async () => {
      try {
        const response = await fetch(`/api/event-photos/${encodeURIComponent(slug)}?page=${nextPage}&pageSize=${pageSize}`, {
          cache: "force-cache",
        })
        if (!response.ok) return

        const { pageUrls = [] } = await response.json()
        pageUrls.forEach((url) => {
          if (!url) return
          const img = new window.Image()
          img.decoding = "async"
          img.src = url
        })
      } catch {
        // Best-effort prefetch only; navigation still works without it.
      }
    }

    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => { preloadNextImages() }, { timeout: 2000 })
    } else {
      window.setTimeout(preloadNextImages, 500)
    }
  }, [basePath, canNext, currentPage, event?.slug, pageHref, pageSize, router, slug])

  const downloadImage = (src) => {
    if (!src) return
    const link = document.createElement("a")
    link.href = src
    link.download = `${event?.title || "event"}_photo.jpg`
    link.rel = "noopener"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const handleImageClick = (src, image) => {
    const imageSrc = image?.fullSrc || src
    const isMobile = typeof window !== "undefined"
      && window.matchMedia("(max-width: 1023px)").matches

    if (isMobile) {
      downloadImage(imageSrc)
      return
    }

    const index = images.indexOf(image)
    setSelectedImage({ src: imageSrc, index })
  }

  const showAt = (index) => {
    const target = images[index]
    if (!target) return
    setSelectedImage({ src: target.fullSrc || target.src, index })
  }
  const hasIndex = selectedImage && selectedImage.index >= 0
  const goPrev = hasIndex && selectedImage.index > 0 ? () => showAt(selectedImage.index - 1) : undefined
  const goNext = hasIndex && selectedImage.index < images.length - 1 ? () => showAt(selectedImage.index + 1) : undefined

  if (!event) {
    return (
      <div data-ws9-reset className="phd-page">
        <section className="c-paper phd-top">
          <Link href="/events-foto" className="back">← All photos</Link>
          <p className="ph-msg">Event not found.</p>
        </section>
      </div>
    )
  }
  const hasPhotos = totalLength > 0 || images.length > 0
  const countLabel = totalLength > 0 ? `${totalLength} photos` : images.length > 0 ? `${images.length} photos` : ""

  const pagerTop = totalPages > 1 && (
    <div className="phd-pager" role="navigation" aria-label="Photo pages">
      {canPrev && <NavButton href={pageHref(1)} label="«" aria="First page" />}
      {canPrev && <NavButton href={pageHref(currentPage - 1)} label="‹ Prev" />}
      {canNext && <NavButton href={pageHref(currentPage + 1)} label="Next ›" />}
      {canNext && <NavButton href={pageHref(totalPages)} label="»" aria="Last page" />}
    </div>
  )

  return (
    <div data-ws9-reset className="phd-page">
      <section className="c-paper phd-top">
        <Link href="/events-foto" className="back">← All photos</Link>
        <div className="head">
          <div className="phd-title">
            {event.date && <p className="phd-date">{formatDate(event.date)}</p>}
            <h1 className="d pg-title">{event.title || "Event Photos"}</h1>
          </div>
          <p className="phd-count">
            {countLabel}
            {totalPages > 1 ? ` · Page ${currentPage} / ${totalPages}` : ""}
          </p>
        </div>
        {!hasPhotos && <p className="ph-msg">No photos available.</p>}
        {hasPhotos && pagerTop}
      </section>

      {hasPhotos && (
        <section className="c-green phd-photos">
          <MasonryGallery
            images={images}
            eagerCount={4}
            onEagerLoaded={prefetchNextPage}
            onImageClick={handleImageClick}
          />

          {totalPages > 1 && (
            <div className="phd-pager phd-pager-end" role="navigation" aria-label="Photo pages">
              {canPrev && <NavButton href={pageHref(currentPage - 1)} label="‹ Previous" />}
              <span className="phd-pos">{currentPage} / {totalPages}</span>
              {canNext && <NavButton href={pageHref(currentPage + 1)} label="Next ›" />}
            </div>
          )}

          {selectedImage && (
            <ImageModal
              imageUrl={selectedImage?.src}
              onClose={() => setSelectedImage(null)}
              onPrev={goPrev}
              onNext={goNext}
              position={hasIndex && images.length > 1 ? `${(currentPage - 1) * pageSize + selectedImage.index + 1} / ${totalLength > 0 ? totalLength : images.length}` : undefined}
              onDownload={() => {
                const link = document.createElement("a")
                link.href = selectedImage?.fullSrc || selectedImage?.src
                link.download = `${event?.title || "event"}_photo.jpg`
                document.body.appendChild(link)
                link.click()
                document.body.removeChild(link)
              }}
            />
          )}
        </section>
      )}
    </div>
  )
}
