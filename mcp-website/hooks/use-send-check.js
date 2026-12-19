"use client"

import { useCallback, useEffect, useState } from "react"

// A send confirmation reads the list again when it opens: "fresh" only after that read succeeded.
export function useSendCheck(open, refresh) {
  const [check, setCheck] = useState("checking")
  const run = useCallback(async () => {
    setCheck("checking")
    const res = await refresh()
    setCheck(res.status === "fresh" ? "fresh" : "failed")
  }, [refresh])
  useEffect(() => { if (open) run(); else setCheck("checking") }, [open, run])
  return { check, retry: run }
}
