"use client"

import { useEffect, useState } from "react"
import { getImageUrls, getImageUrlsFromBucket } from "@/config/firebaseStorage"

const SHOWCASE_FOLDER = "foto/showcase"
const SHOWCASE_PROD_BUCKET =
  process.env.NEXT_PUBLIC_SHOWCASE_STORAGE_BUCKET || "mcp-website-2a1ad.firebasestorage.app"

function shuffle(list) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

let pending = null

// One storage listing per page load, shared by every home section.
function loadShowcase() {
  if (!pending) {
    pending = (async () => {
      let urls = await getImageUrls(SHOWCASE_FOLDER)
      if (urls.length === 0 && process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET !== SHOWCASE_PROD_BUCKET) {
        urls = await getImageUrlsFromBucket(SHOWCASE_FOLDER, SHOWCASE_PROD_BUCKET)
      }
      return shuffle(urls.filter(Boolean))
    })().catch((error) => {
      pending = null
      console.error("Error fetching showcase images:", error)
      return []
    })
  }
  return pending
}

// Returns `count` showcase photos starting at `offset` of the shared shuffle
// (wrapping when the folder is small), so sections rarely repeat each other.
export function useShowcaseImages(count, offset = 0) {
  const [images, setImages] = useState([])

  useEffect(() => {
    let alive = true
    loadShowcase().then((urls) => {
      if (!alive || urls.length === 0) return
      setImages(Array.from({ length: Math.min(count, urls.length) }, (_, i) => urls[(offset + i) % urls.length]))
    })
    return () => {
      alive = false
    }
  }, [count, offset])

  return images
}
