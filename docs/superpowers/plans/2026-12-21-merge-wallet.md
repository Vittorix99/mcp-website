# Merge soci e wallet Pass2U Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge che lascia la tessera completa (dati scelti, account collegato, wallet riusato) e wallet con errori leggibili.

**Architecture:** Il client Pass2U usa l'indirizzo giusto (`PUT /models/{model}/passes/{pass}`); il servizio riusa il pass esistente invece di ricrearlo (annullare non libera il codice a barre). Il merge accetta scelte per campo (`source`/`target`, mai valori nuovi) e l'email segue l'account che resta. Il 409 "mergeable" porta i dati per la tabella; i due pannelli la mostrano.

**Tech Stack:** Python 3.11 (Firebase Functions, Firestore, pytest), Next.js/React (`mcp-website`).

**Spec:** `docs/superpowers/specs/2026-12-21-merge-wallet-design.md`

## Global Constraints

- Lingua dei messaggi utente: italiano. Nessun segreto nei log. Nessun dato personale nei commit/PR.
- Campi scegliibili: `name`, `surname`, `email`, `phone`, `birthdate`; valori ammessi `"source"` o `"target"`. Altro → 422.
- Pass2U: base `https://api.pass2u.net/v2`, header `x-api-key`, `Accept: application/json`, `Content-Type: application/json`; annullare = `PUT {"voided": true}`, riattivare = `PUT {"voided": false, "fields": [...]}`.
- Le email/telefoni finali sono sempre uno dei due già esistenti (i fence dei contatti sono già toccati dal merge).
- Una sola scrittura Firestore atomica per il merge (resta `merge_atomic`); effetti Pass2U solo dopo il commit.
- Test: `cd mcp-backend/functions && ../../.venv/bin/python -m pytest <path> -q -p no:cacheprovider`. Suite API sull'emulatore con lo script `run_api.py` dello scratchpad.
- Niente push/merge/deploy senza il sì del proprietario; produzione con il suo click.

## Review Focus

1. Merge con `choices` che contraddice l'account (email scelta ≠ email della tessera con uid) → 422, nessuna scrittura.
2. Due uid diversi → resta 409 anche con `choices`.
3. Pass2U giù o risposta strana durante il merge → merge riuscito, `wallet_status="failed"` con messaggio, niente eccezione.
4. Tessera senza pass e codice a barre già occupato (pass orfano) → messaggio chiaro, non "None".
5. Rinnovo con wallet esistente → stesso pass aggiornato, nessun secondo pass.

---

### Task 1: Client Pass2U sul percorso del modello

**Files:**
- Modify: `mcp-backend/functions/clients/pass2u_client.py`
- Test: `mcp-backend/functions/tests/unit/clients/test_pass2u_client.py` (nuovo)

**Interfaces:**
- Produces: `Pass2URoutes.update_pass(model_id: str, pass_id: str, api_key: str, body: dict, timeout: int = 10) -> Pass2UApiResult` (PUT); `Pass2URoutes.invalidate_pass(model_id: str, pass_id: str, api_key: str, timeout: int = 10) -> Pass2UApiResult` = `update_pass(..., {"voided": True})`. Elimina `_Endpoints.INVALIDATE_PASS`, aggiunge `_Endpoints.PASS = "/models/{model_id}/passes/{pass_id}"`.

- [ ] **Step 1: test** (`monkeypatch` su `requests.put`): `test_update_pass_puts_model_path_with_json_headers` asserisce URL `…/models/371225/passes/abc`, header `Accept: application/json` e `x-api-key`, body inviato; `test_invalidate_pass_sends_voided_true` asserisce body `{"voided": True}`; `test_update_pass_logs_and_returns_error_result_on_403` asserisce `ok is False` e `error_message` valorizzato.
- [ ] **Step 2:** esegui, atteso FAIL (signature).
- [ ] **Step 3:** implementa `update_pass` riusando la struttura di `create_pass` (log errori con `operation="update_pass"`), `invalidate_pass` come wrapper.
- [ ] **Step 4:** esegui i test, atteso PASS. **Step 5:** commit `fix: use Pass2U model path to void and update passes`.

### Task 2: Servizio Pass2U: errori chiari e riuso del pass

**Files:**
- Modify: `mcp-backend/functions/services/memberships/pass2u_service.py`, `mcp-backend/functions/interfaces/services.py`
- Test: `mcp-backend/functions/tests/unit/services/test_pass2u_service.py` (aggiorna e aggiungi)

**Interfaces:**
- Consumes: Task 1.
- Produces: `class Pass2UError(Exception)` (messaggio italiano in `str(err)`); `Pass2UService.update_membership_pass(pass_id: str, membership_id: str, membership: Membership) -> MembershipPassResult`; `Pass2UService.ensure_membership_pass(membership_id: str, membership: Membership, existing_pass_id: str | None = None) -> MembershipPassResult` (update se `existing_pass_id`, altrimenti create; solleva `Pass2UError`); `invalidate_membership_pass(pass_id) -> bool` (404 ora → `False`, perché con il modello sbagliato non è "già eliminato"); `create_membership_pass` resta `Optional` (avvolge la creazione che solleva). Stessi metodi (`ensure_membership_pass`, `update_membership_pass`) su `FakePass2UService` (restituisce `MembershipPassResult` deterministico con lo stesso `pass_id` se `existing_pass_id`) e su `DisabledPass2UService` (solleva `Pass2UError("Wallet Pass2U disattivato in questo ambiente")`). Aggiungi `ensure_membership_pass` a `Pass2UServiceProtocol`.
- Messaggi: 403/409 con "Duplicated barcode" → `"Esiste già un pass Pass2U con il codice a barre di questa tessera ma non è collegato: collegalo o annullalo da Pass2U"`; altro errore HTTP → `"Pass2U ha risposto <status>: <messaggio>"`; payload senza `passId` → `"Pass2U non ha restituito l'id del pass"`.

- [ ] **Step 1: test:** `ensure` senza existing crea (stesso body di oggi); `ensure` con existing chiama `update_pass` con `voided False` e i tre campi nome/validità/mail (+ `expirationDate`); se l'update con `expirationDate` risponde 400/422 riprova senza; duplicate barcode → `Pass2UError` col messaggio sopra; 404 invalidate → `False`; `create_membership_pass` resta `None` su errore. Aggiorna il test esistente sul 404.
- [ ] **Step 2:** FAIL. **Step 3:** implementa (estrai `_create` che solleva e fai chiamare `create_membership_pass` e `ensure`). **Step 4:** PASS. **Step 5:** commit.

### Task 3: Regole di merge: scelte per campo e email legata all'account

**Files:**
- Modify: `mcp-backend/functions/domain/membership_rules.py`, `mcp-backend/functions/repositories/membership_repository.py` (`merge_atomic`), `mcp-backend/functions/interfaces/repositories.py`
- Test: `mcp-backend/functions/tests/unit/domain/test_membership_rules.py` (o il file esistente più vicino), `tests/synthetic_api/test_q07_integrity.py` (aggiorna `test_merge_leaves_survivor_unbound_when_emails_differ`)

**Interfaces:**
- Produces: `combine_membership_models(source: Membership, target: Membership, choices: dict[str, str] | None = None) -> Membership`; `merge_preview(source: Membership, target: Membership) -> dict` con chiavi `source`, `target` (ognuno `{name, surname, email, phone, birthdate}`), `email_locked: "source" | "target" | None`, `blocked: bool`; `merge_atomic(source_id: str, target_id: str, choices: dict[str, str] | None = None)`. Il wallet del target resta (`wallet_pass_id`, `wallet_url` copiati dal target); `old_wallet_ids` contiene solo il pass della sorgente se presente e diverso da quello del target.
- Regole: scelta vuota (valore mancante dal lato scelto) → usa l'altro lato; `uid = target.uid or source.uid`; se solo un lato ha `uid` l'email finale è quella di quel lato e una scelta `email` diversa solleva `ValidationError("L'email è vincolata all'account della tessera")`; due uid diversi → resta il `ConflictError` già presente.

- [ ] **Step 1: test** (unit su `combine`/`merge_preview`): default invariato senza uid; scelta `source` per `name`; scelta vuota fa fallback; uid solo sorgente → email sorgente e uid mantenuto (anche con email diverse); scelta email contraria al lock → `ValidationError`; `merge_preview` marca `email_locked` e `blocked`; wallet del target preservato. Aggiorna il test API che oggi si aspetta "survivor unbound" e aggiungi un caso `merge_atomic` con `choices` sull'emulatore.
- [ ] **Step 2:** FAIL. **Step 3:** implementa e passa `choices` fino a `combine` in `merge_atomic`. **Step 4:** PASS (unit + API di merge: `pytest tests/synthetic_api/test_q07_integrity.py -k merge` via emulatore). **Step 5:** commit.

### Task 4: MergeService e DTO: scelte e wallet riusato

**Files:**
- Modify: `mcp-backend/functions/services/memberships/merge_service.py`, `mcp-backend/functions/dto/membership_api.py`, `mcp-backend/functions/api/admin/members_api.py`
- Test: `mcp-backend/functions/tests/unit/services/test_merge_service.py`, `tests/unit/dto/` (se esiste il file DTO membership, altrimenti nello stesso test API)

**Interfaces:**
- Consumes: Task 2, Task 3.
- Produces: `MergeMembershipsRequestDTO.choices: dict[str, Literal["source", "target"]] = {}` con validatore che accetta solo le chiavi `name, surname, email, phone, birthdate`; `MergeService.merge(source_id: str, target_id: str, choices: dict | None = None) -> dict` con in più `wallet_status: "ok" | "failed" | "skipped"` e `wallet_error: str | None` (le chiavi esistenti restano). Dopo il commit: annulla i pass in `old_wallet_ids` (non bloccante), poi `ensure_membership_pass(target_id, refreshed, existing_pass_id=refreshed.wallet_pass_id)` e `set_wallet`; `Pass2UError`/eccezioni → `failed` con messaggio; provider disattivato → `skipped`.

- [ ] **Step 1: test:** merge con `choices` le passa a `merge_atomic`; target con wallet → `ensure` chiamato con `existing_pass_id` e `wallet_status == "ok"`; `Pass2UError` → merge riuscito con `wallet_status == "failed"` e messaggio; scelta con chiave sconosciuta → `ValidationError` dal DTO (422).
- [ ] **Step 2:** FAIL. **Step 3:** implementa. **Step 4:** PASS. **Step 5:** commit.

### Task 5: Wallet admin (crea, annulla, rinnova) e 409 con anteprima

**Files:**
- Modify: `mcp-backend/functions/services/memberships/memberships_service.py` (`renew`, `create_wallet_pass`, `invalidate_wallet_pass`, `_build_mergeable_conflict`, `update`)
- Test: `mcp-backend/functions/tests/unit/services/test_memberships_service.py`

**Interfaces:**
- Consumes: Task 2, Task 3 (`merge_preview`).
- Produces: `create_wallet_pass` usa `ensure_membership_pass(..., existing_pass_id=membership.wallet_pass_id)` e converte `Pass2UError` in `ExternalServiceError(str(err))`; `invalidate_wallet_pass` svuota solo `wallet_url` e tiene `wallet_pass_id` (così "Crea wallet" riattiva lo stesso pass); `renew` con `create_wallet` usa `ensure` (con `existing_pass_id=old_wallet_id`) e salta l'annullamento; il payload del 409 `mergeable` aggiunge `merge_preview` (output di `merge_preview(conflicting, current)`) oltre alle chiavi attuali.

- [ ] **Step 1: test:** `create_wallet_pass` con pass esistente riattiva e non crea; errore `Pass2UError` → messaggio leggibile (non contiene "None"); `invalidate_wallet_pass` tiene `wallet_pass_id`; `renew` con wallet esistente chiama `ensure` una sola volta e mai `create`; il 409 contiene `merge_preview["email_locked"]`.
- [ ] **Step 2:** FAIL. **Step 3:** implementa. **Step 4:** PASS + suite `tests/unit` completa. **Step 5:** commit.

### Task 6: Pannello vecchio: tabella di scelta nel dialogo di merge

**Files:**
- Modify: `mcp-website/components/admin/memberships/MembershipsModal.jsx`, `mcp-website/app/admin/memberships/page.jsx` (`mergeConflict`, `confirmMerge`), `mcp-website/hooks/useAdminMemberships.js` (`merge`, risposta 409), `mcp-website/services/admin/memberships.js` (`mergeMemberships(source_id, target_id, choices)`)
- Test: test del componente/hook se esistono nel progetto; altrimenti prova manuale su `localhost:3005`.

**Interfaces:**
- Consumes: payload 409 `merge_preview` (Task 5) e `choices` (Task 4).
- Produces: `mergeMemberships(source_id, target_id, choices = {})` invia `choices` solo se non vuoto; il dialogo mostra una riga per campo con due scelte (sorgente/destinazione), la riga email bloccata se `email_locked`, e il pulsante unisci disabilitato se `blocked` (messaggio "Due account diversi: serve una verifica manuale"); dopo il merge mostra `wallet_status`/`wallet_error`.

- [ ] **Step 1:** cabla `merge_preview` dal 409 fino al dialogo. **Step 2:** tabella con preselezione = destinazione (comportamento di oggi). **Step 3:** invia `choices` e mostra l'esito wallet. **Step 4:** `npm run lint` e prova manuale (409 con e senza account). **Step 5:** commit.

### Task 7: admin-next: stessa tabella

**Files:**
- Modify: `mcp-website/components/admin-next/MembershipForm.jsx` (blocco `conflict`), `mcp-website/app/admin-next/memberships/page.jsx` (`save`, `merge`), stesso `services/admin/memberships.js`
- Interfaces: uguali al Task 6 (conflitto `{ sourceId, targetId, name, preview }`; `onMerge(conflict, choices)`).

- [ ] **Step 1–4:** come Task 6 usando le classi `an-*` del pannello. **Step 5:** commit. (Questo pannello è in evoluzione nell'altra sessione: tenere il diff minimo.)

### Task 8: Verifica, PR e rilascio

- [ ] Suite unit completa e suite API sull'emulatore (merge, wallet, q07). Atteso: tutto verde, tranne l'eventuale `test_scheduler_time_parsing` già noto (verificare su ambiente pulito se possibile).
- [ ] Review indipendente (code-review high) e correzioni.
- [ ] Push del branch, PR su `main`, attesa CI verde, merge con `--squash`; staging automatico; il proprietario approva la produzione. Poi prova sul sito: "Crea wallet" su una tessera di prova e un merge di prova.

## Self-review

Copertura spec: wallet (Task 1, 2, 5), scelte campi (3, 4, 6, 7), uid/email (3), errori (2, 4, 5), rischi (Review Focus ↔ Task 3, 4, 2, 5). Nomi coerenti: `ensure_membership_pass`, `merge_preview`, `choices`, `wallet_status`.
