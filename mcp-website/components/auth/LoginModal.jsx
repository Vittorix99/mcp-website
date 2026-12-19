"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import "./login-modal.css"
import { login, getIdTokenResult } from "@/config/firebase"
import { routes } from "@/config/routes"
import { useUser } from "@/contexts/userContext"
import { Loader2 } from "lucide-react"

export default function LoginModal({ open, onOpenChange, hideTrigger = false }) {
  const [internalOpen, setInternalOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const router = useRouter()
  const { setUser, setIsAdmin } = useUser()

  const handleEmailLogin = async (e) => {
    e.preventDefault()
    setError("")
    setIsLoading(true)

    try {
      const result = await login(email, password)
      if (result?.error) {
        setError(result.error)
        return
      }
      const user = result?.user
      const token = await getIdTokenResult()

      setUser(user)
      handleOpenChange(false)

      if (!!token.claims.admin) {
        setIsAdmin(token.claims.admin)
        router.push(routes.admin.dashboard)
      } else {
        router.push(routes.home)
      }
    } catch (error) {
      setError("Si è verificato un errore durante il login")
      console.error("Login error:", error)
    } finally {
      setIsLoading(false)
    }
  }

  const fadeIn = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: 0.2 },
  }

  const isControlled = typeof open === "boolean"
  const currentOpen = isControlled ? open : internalOpen

  const handleOpenChange = (nextOpen) => {
    if (!isControlled) {
      setInternalOpen(nextOpen)
    }
    if (onOpenChange) {
      onOpenChange(nextOpen)
    }
  }

  // Focus return: while closed, track the last focused element (the menu/trigger that opens the
  // modal may unmount, so it cannot be read after opening); give it back on close. Falls back to the burger.
  const lastFocusRef = useRef(null)
  const openerRef = useRef(null)
  useEffect(() => {
    if (currentOpen) {
      openerRef.current = lastFocusRef.current
      return undefined
    }
    const onFocusIn = (event) => {
      lastFocusRef.current = event.target
    }
    lastFocusRef.current = document.activeElement
    document.addEventListener("focusin", onFocusIn)
    return () => document.removeEventListener("focusin", onFocusIn)
  }, [currentOpen])

  const returnFocus = (event) => {
    event.preventDefault()
    const opener = openerRef.current
    const burger = document.querySelector(".home-header .burger")
    const target =
      opener && opener.isConnected && opener !== document.body
        ? opener
        : burger && burger.offsetParent !== null
          ? burger
          : document.querySelector(".home-header button.link:not(.burger)")
    target?.focus()
  }

  return (
    <Dialog open={currentOpen} onOpenChange={handleOpenChange}>
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button variant="ghost" className="text-white hover:text-mcp-orange transition-colors">
            LOGIN
          </Button>
        </DialogTrigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="lm-overlay" />
        <DialogPrimitive.Content
          data-ws9
          data-ws9-reset
          className="lm"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            document.getElementById("email")?.focus()
          }}
          onCloseAutoFocus={returnFocus}
        >
          <DialogPrimitive.Title className="d lm-title">Login to MCP</DialogPrimitive.Title>
          <DialogPrimitive.Close className="lm-close" aria-label="Close">
            <span aria-hidden="true">×</span>
          </DialogPrimitive.Close>
          <motion.form
            onSubmit={handleEmailLogin}
            className="lm-form"
            initial="initial"
            animate="animate"
            exit="exit"
            variants={fadeIn}
          >
            <div className="lm-field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="lm-input"
                placeholder="Enter your email"
                autoComplete="email"
                required
              />
            </div>
            <div className="lm-field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="lm-input"
                placeholder="Enter your password"
                autoComplete="current-password"
                required
              />
            </div>
            <AnimatePresence>
              {error && (
                <motion.p
                  className="lm-error"
                  role="alert"
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                >
                  {error}
                </motion.p>
              )}
            </AnimatePresence>
            <button type="submit" className="btn fill lm-cta" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="lm-spin" aria-hidden="true" />
                  Logging in...
                </>
              ) : (
                "Login"
              )}
            </button>
          </motion.form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  )
}
