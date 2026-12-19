"use client"

import { useCallback, useEffect, useRef, useState } from "react"

// A send confirmation reads the list again when it opens: "fresh" only after that read succeeded.
export function useSendCheck(open, refresh) {
  const [check, setCheck] = useState("checking")
  const request = useRef(0)
  const run = useCallback(async () => {
    const mine = ++request.current
    setCheck("checking")
    const res = await refresh()
    // A newer check (or the dialog closing) replaced this one: its answer is about something else.
    if (mine === request.current) setCheck(res.status === "fresh" ? "fresh" : "failed")
  }, [refresh])
  useEffect(() => {
    if (open) run()
    else setCheck("checking")
    return () => { request.current += 1 }
  }, [open, run])
  return { check, retry: run }
}
