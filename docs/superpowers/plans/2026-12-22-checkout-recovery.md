# Recupero checkout e prove PayPal Sandbox

PR A basata sulla #97. Obiettivo: un solo acquisto per ordine, esito visibile al cliente e posti liberati appena il rifiuto è definitivo. La verifica differita può leggere PayPal e riparare lo stato locale. Solo il checkout può chiedere una cattura.

## Sequenza di lavoro

- [x] In `scripts/deployment/release.py` e `.github/workflows/release.yml` aggiungere una verifica pagamenti dopo il deploy di staging e prima di `production-gate`. Per le modifiche a checkout, pagamenti, recupero, task e relativi controlli usare il percorso normale. Coprire anche modifiche accumulate dall'ultimo rilascio, percorsi rapidi, test saltati, falliti, annullati e risultati di un altro commit. Un esito mancante blocca la promozione.
- [ ] In `event_capacity_repository.py` registrare nella stessa scrittura del passaggio a capturing l'inizio del tentativo e una richiesta persistente di verifica. Conservare il collegamento ordine, prenotazione e riserva sconto. Serializzare tentativi e recupero con versioni Firestore, anche al rientro da PayPal. Nessuna chiamata al provider dentro una transazione ripetibile.
- [ ] In `event_payment_service.py` distinguere rifiuto definitivo, cattura finale verificata, richiesta interrotta ed esito pendente. Controllare ordine, evento, importo, valuta, autorizzazioni e tutte le catture. Un ordine COMPLETED con cattura DECLINED può liberare il posto. La sola assenza di catture dopo un timeout richiede ulteriori verifiche.
- [ ] In `dto/preorder.py`, `services/paypal.js` e `PayPalSection.jsx` introdurre la conferma esplicita «Riprova pagamento». Il server emette una prova monouso a scadenza breve legata al checkout originale solo se il retry è ammissibile. Ricontrollare PayPal e acquisire atomicamente il diritto ad un solo retry con la stessa chiave. Dopo un secondo timeout consentire solo consultazione. Nessuna cattura al refresh, alla chiusura, su doppio clic o su un ordine diverso. In caso incerto mostrare «Pagamento in verifica» e impedire nuovi tentativi concorrenti.
- [ ] Integrare trigger Firestore con retry, coda e gestore privato autenticato. Usare identificativi deterministici, esecuzione ripetibile, scadenze basate sull'inizio della cattura e alert per mancato accodamento. Verifiche previste a 2, 5, 10 e 15 minuti da validare sui timeout effettivi. Saltare PayPal se acquisto, posti e sconto sono già coerenti. Dopo l'ultimo controllo incerto mantenere il posto e avvisare l'admin.
- [ ] Riutilizzare `event_order_recovery_service.py` per pagamenti verificati. Riprendere anche dopo interruzioni tra acquisto, partecipanti, chiusura posti e ordine. Inviare all'admin i casi esclusi dal recupero, comprese nuove tessere e rinnovi. Con rifiuto definitivo completare anche eventuali sblocchi parziali del codice sconto. Proteggere ordini rimborsati e ordini precedenti al rilascio.

## Stato del controllo di rilascio

Implementato il controllo di promozione, da collaudare nel primo deploy protetto seguendo [RELEASE_FLOW](../../operations/RELEASE_FLOW.md). La prova Sandbox ripete la richiesta del cliente dopo una risposta di successo. La perdita di risposta tra provider e backend è coperta con l'emulatore. Le prove sulla coda e sul retry esplicito dipendono dai corrispondenti interventi ancora aperti.

### Preflight staging

- Identità GitHub `PAYPAL_TEST_SERVICE_ACCOUNT` configurata e federata per il workflow protetto di staging. Il ruolo Firestore consente lettura, creazione e modifica. L'accesso a Secret Manager è limitato a `PAYPAL_CLIENT_SECRET` nel progetto di staging.
- Cloud Tasks API abilitata in staging. Restano da creare la coda e il gestore con invocazione privata.
- OAuth Sandbox e le due catture di prova sono state verificate tramite la API PayPal. Il checkout riuscito sul backend di staging ha verificato una singola cattura, una sola ricevuta anche dopo replay, un biglietto, la prenotazione e lo sconto.
- Il timeout distribuito di `capture_order_event` è 60 secondi in staging e produzione. La prima verifica è prevista dopo 120 secondi e dovrà confermare l'esito con una lettura PayPal prima di qualsiasi modifica.
- Eseguito il worker da una sessione operativa con Firestore di staging e PayPal Sandbox. Il rifiuto restituito nella forma `CREATED / CAPTURE / DECLINED` con cattura finale ha liberato posto e sconto. L'ordine senza cattura ha conservato entrambi. La seconda esecuzione ha lasciato invariata la prenotazione.
- La prova durante il deploy verifica il diniego senza credenziali IAM e il rilascio del checkout dopo una consegna reale Cloud Tasks. Si attiva solo quando il worker privato entra nell'inventario di staging e il suo URL è configurato.

## Avvio della cattura e verifica PayPal

La scrittura atomica che porta la prenotazione a `capturing` registra `captureStartedAt` e crea `checkout_recovery_requests/{orderId}` con i riferimenti a evento, posti e codice sconto. Gli ordini storici restano invariati. Il lettore condiviso con il recupero admin distingue cattura completata, cattura finale rifiutata ed esito incerto. Autorizzazioni, rimborsi, più catture, valori incoerenti e assenza di cattura non consentono lo sblocco automatico. Gli errori di lettura PayPal si propagano al chiamante.

Il dispatcher crea quattro task per ordine a 2, 5, 10 e 15 minuti. I nomi sono deterministici, così un errore a metà invio o una consegna ripetuta riparte senza duplicare i task. Il worker IAM legge PayPal. Un pagamento completato con emissione incompleta viene segnalato per il recupero amministrativo. Per un rifiuto finale rilascia posto e sconto insieme, dopo aver verificato che ordine e acquisti non siano cambiati. Un esito incerto lascia la prenotazione intatta e l’ultimo task registra un avviso.

### Attivazione controllata della coda

- Staging ha la coda `checkout-recovery` in `us-central1` e l'identità `checkout-task-invoker`. Il runtime ha il ruolo di accodamento sulla sola coda e può usare quella sola identità per autenticare le richieste.
- `MCP_CHECKOUT_TASK_URL` è assente, quindi le due funzioni restano fuori dall'inventario attivo. L'attivazione richiede la creazione controllata del worker privato e del trigger, il permesso Cloud Run Invoker per l'identità dedicata e il collegamento al suo URL Cloud Run effettivo. Il preflight verifica identità e assenza di accesso pubblico. L'esecuzione di un deploy ordinario conserva i controlli sulla baseline.
- Prima di abilitare il recupero del pagamento completato, serializzare gli effetti su sconto, acquisto e biglietti con l'eventuale rimborso amministrativo. Il controllo dello stato dell'ordine impedisce di riscrivere gli stati terminali, ma non costituisce una transazione unica per la materializzazione.
- Sul nuovo inventario provare accodamento, consegna OIDC, diniego senza autenticazione, consegna duplicata, retry del trigger su errore temporaneo, risposta PayPal persa ed esito incerto. Collegare l'avviso finale agli alert operativi. Il retry esplicito del cliente resta separato dall'esecuzione dei task.

### Perimetro del collaudo staging

Usare al massimo 20 checkout sintetici per il primo collaudo. Quattro task per ordine producono 80 creazioni e 80 consegne al primo tentativo. Con il limite di cinque tentativi per task, il totale stimato è 480 operazioni Cloud Tasks, esclusi i tentativi del dispatcher di creare nuovamente un task e le letture di diagnostica. Il costo del solo Cloud Tasks è inferiore a un centesimo di dollaro anche oltre la quota gratuita. Build, worker, Firestore, Eventarc e log hanno tariffe separate. La prova non attiva job periodici.

Coprire ordine pagato, rifiuto definitivo, timeout con esito pendente e consegna ripetuta dello stesso task. Controllare anche il diniego di invocazione senza credenziali IAM. Registrare come completata la prova solo dopo aver verificato le scritture e gli esiti sul progetto di staging.

## Prove obbligatorie

| Ambiente | Verifica | Criterio di successo |
|---|---|---|
| CI con emulatore e provider simulato | Doppio clic, due schede, token scaduto, richiesta ripetuta, tentativo originale lento | Al massimo un retry esplicito, chiave invariata, una sola registrazione per partecipante |
| CI con emulatore | Arresto dopo ogni scrittura, due task simultanei, sconto già liberato, risposta persa, cattura tardiva, PENDING, dati incoerenti | Nessun doppio effetto, nessuna perdita di posti pagati, escalation verificata |
| Staging e PayPal Sandbox | Checkout con acquirente sandbox e ordine sintetico univoco. Confrontare ordine, cattura, acquisto, partecipanti e stato della riserva | Una cattura finale corretta, un solo acquisto, biglietti attesi, task concluso |
| Staging e PayPal Sandbox | Rifiuto simulato dal provider e risposta persa dopo cattura su ordine di prova | Rifiuto libera posti e sconto. Se il pagamento è riuscito il recupero completa i biglietti senza nuovo addebito |
| Staging | Esecuzione reale del trigger e della coda, consegna ripetuta, accesso non autorizzato, errore di accodamento | Invocazione privata, deduplicazione e segnalazione verificate |

Vincolare le prove al progetto staging, endpoint sandbox, dati sintetici e revisione della pipeline. Nessun parametro pubblico per iniettare guasti. Pubblicare solo esiti e identificativi tecnici oscurati. Se serve approvazione interattiva dell'acquirente, farla eseguire al proprietario e verificare il risultato lato server sullo stesso ordine. Per la nuova topologia verificare configurazione IAM, baseline e ripristino prima del rilascio. Mantenere l'approvazione umana per produzione.
