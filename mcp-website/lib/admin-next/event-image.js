import { uploadImageToStorage } from "@/config/firebaseStorage"

// Same convention as the current admin: the file is stored as events/<name>.jpg
// and the event keeps only the base name.
export async function uploadEventImage(file) {
  const baseName = file.name.replace(/\.[^/.]+$/, "")
  const url = await uploadImageToStorage("events", `${baseName}.jpg`, file)
  if (!url) throw new Error("Caricamento dell'immagine non riuscito.")
  return baseName
}
