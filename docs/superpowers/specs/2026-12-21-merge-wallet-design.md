# Merge soci e wallet Pass2U: revisione (design)

Data: 2026-12-21. Branch: `fix/merge-wallet-logic`. Stato: da approvare.

## Perché
Il 20-21/12 due merge di soci sono riusciti, ma il wallet no ("Pass2U ha restituito None") e gli account sono rimasti scollegati. I dati finali non si possono scegliere. Obiettivo: merge che lascia la tessera completa (dati scelti, account, wallet) senza interventi manuali.

## Cause trovate
1. Invalidazione pass: `DELETE /passes/{id}` non esiste (403). Il metodo che funziona è `PUT /models/{modelId}/passes/{passId}` con `{"voided":true}`. L'errore è ignorato ("non bloccante").
2. Un pass annullato tiene il codice a barre (= id tessera): ricreare un pass per la stessa tessera dà sempre "Duplicated barcode". Vale anche per rinnovo, eliminazione e "crea wallet".
3. Il merge azzera `wallet_pass_id` della tessera che resta e ne crea uno nuovo: fallisce per il punto 2.
4. `create_membership_pass` trasforma ogni errore in `None`: il pannello non sa perché.
5. Il merge scarta l'account (`uid`) della sorgente se le email sono diverse; poi dipende dal login.
6. Nessuna scelta dei dati finali: vince sempre la destinazione, la sorgente riempie solo i vuoti.

## Cosa cambia
### Wallet (backend)
- Client Pass2U: `invalidate` con il PUT giusto; nuovo `update/reactivate` (PUT con `voided:false` e campi nome/validità/mail).
- Errori distinti (es. barcode duplicato) invece di `None`.
- Merge e "crea wallet": se esiste già un pass con il codice a barre della tessera lo si riattiva e aggiorna, si crea solo se manca. Si annulla solo il pass della tessera eliminata.
- Esito del wallet nella risposta del merge (riuscito o no).
- Rinnovo e eliminazione usano lo stesso metodo corretto.

### Dati finali del merge (backend + due pannelli)
- Il merge parte quando, modificando una tessera A, si inserisce l'email di B (409 "mergeable"). Sorgente = B, destinazione = A.
- La richiesta accetta una scelta facoltativa per campo: `sorgente` o `destinazione`, per nome, cognome, email, telefono, data di nascita. **Mai un valore nuovo**: l'email finale è una delle due. Senza scelta resta il comportamento di oggi.
- Pannello: una tabella nel dialogo di conferma merge, due colonne (sorgente/destinazione) con i valori, scelta per riga. Stessa cosa nel pannello vecchio (`app/admin/memberships`) e in `admin-next`.
- Backend valida i nomi dei campi e i valori ammessi (422 altrimenti).

### Account (uid) e email
Verificato nel codice (`get_for_account`): il login collega l'account solo se l'email è verificata, l'email dell'account coincide con quella della tessera e la tessera non ha un altro uid. Quindi l'email finale deve seguire l'uid che resta.
- Nessuna delle due ha un uid: l'email si sceglie liberamente tra le due; il login collega da solo.
- Una sola ha un uid: l'uid resta e l'email finale è **forzata** a quella della tessera con l'uid. Il dialogo mostra la riga bloccata.
- Tutte e due hanno un uid diverso: resta il blocco 409 manuale.
- Il merge non azzera più l'uid quando le email sono diverse (oggi lo faceva e causava il login rotto dopo i due merge).

## Non incluso
- Riscrittura del frontend admin oltre al dialogo di merge.
- Prove sul telefono con wallet reale (le fa il proprietario).

## Test
- Unit con un Pass2U finto fedele al comportamento reale (PUT, barcode duplicato, pass voided).
- Casi: merge con e senza pass, email diverse, uid diversi, scelta campi, scelta non valida.
- Suite API sull'emulatore. Review indipendente prima della PR.

## Consegna
Branch → PR → CI → merge → staging automatico → produzione con click del proprietario. Nessun push o merge senza il suo sì.

## Rischi
- Effetto di "voided" sul telefono non provato (la documentazione Pass2U non lo dice). La correttezza non dipende da questo: il pass della tessera che resta viene riusato e riattivato. Il pass della tessera eliminata viene annullato; se sul telefono resta visibile, il codice a barre non porta più a una tessera. Da controllare una volta sul vecchio pass di uno dei due soci (ancora installato su Android).
- I due pannelli: l'altra sessione lavora su `admin-next`; possibili conflitti nel dialogo.
