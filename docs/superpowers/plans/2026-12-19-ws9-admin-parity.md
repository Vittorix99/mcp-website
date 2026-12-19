# Nuovo admin: completare le funzioni mancanti (2026-12-19)

Richiesta owner: tutte le funzioni del vecchio admin nel nuovo; prove locali → PR → staging → produzione; email provate in staging; misurare se il redesign migliora le operazioni.
Fonte dei gap: audit del 19/12 su `feat/ws9-admin-next` (checklist `design/mockups/admin/PARITY.md`).

## Blocchi (in ordine)

1. Sicurezza email e omaggi: difetti A–D (invio biglietto attivo di default, conteggio "Invia a tutti", biglietto normale agli omaggi), aggiunta omaggio dedicata, email omaggio singola e a tutti, badge inviata/non inviata.
2. Partecipanti: "Includi tesseramento" in aggiunta; collegare un partecipante esistente a una tessera.
3. Sconto soci automatico (`membersOnly`, #88) nei codici sconto.
4. Funzioni minori: messaggio personalizzato per la posizione; contatori ingressi dagli scan, data di nascita e badge socio alla porta; verifica stato link scanner; campi template campagna; campi personalizzati iscritto; statistiche e riepilogo per evento; filtro acquisti in scheda socio; avviso modello wallet.

5. Efficienza (approvato 19/12): liste in memoria, aggiornamento della sola riga, richieste ridotte, risposte compresse. Si fa subito dopo il blocco 1.
6. Funzioni migliori (approvato 19/12): "Da controllare" con invio a tutti, ricerca unica delle persone.

Ordine: 1, 5, 6, 2, 3, 4.

Ogni blocco: implementazione (Sonnet), revisione (Sonnet high), commit. Poi revisione finale del branch.

## Fuori da questo lavoro

- Raggruppare le funzioni backend dell'admin in meno servizi: dopo il rilascio, con piano proprio.
- Eliminazione acquisti: serve prima il controllo backend (decisione owner 1/12).
- Selettore home con anteprima: arriva con il rilascio del redesign pubblico; non è nella base di questo branch.
- `membership_type`: servono i valori ammessi dall'owner.

## Verifica

Locale con emulatori; gli invii email sono intercettati, mai reali. In staging: solo casella di prova designata.
Confronto vecchio/nuovo: richieste al server per schermata, peso dei dati scaricati, numero di click per le operazioni principali.
