# WS3 — Primo blocco: tempi ed errori HTTP

Stato: approvato dal proprietario in chat il 2026-11-03.
Esecuzione nativa; una sola review finale. Base: `f1d70ffe` più le regole lean approvate e la pulizia `e320e55`
già verificata (PR #3). Nessuna modifica a `main` eseguita dall’agente.

## Obiettivo

Sapere quale funzione risponde, quanto impiega e con quale esito. Nessun
deploy o servizio di monitoraggio aggiuntivo in questo blocco.

## Perimetro e soluzione

I 128 endpoint HTTP esportati passano già dai decoratori comuni:
20 pubblici, 102 admin e 6 member. Integrare lì una funzione condivisa,
senza riscrivere controller o modificare le verifiche di autenticazione.

Per ogni invocazione produrre un record JSON su stdout con soli campi:
`event`, `severity`, `environment`, `function`, `request_id`, `method`,
`status_code`, `duration_ms`. Generare un UUID nuovo; metodo limitato ai
verbi HTTP standard, altrimenti `OTHER`. Non acquisire body, query, URL,
header ricevuti, token, email, identità utente o messaggi delle eccezioni.

Restituire `X-Request-ID` nelle risposte gestite, preservando status, body,
content-type e header esistenti. Registrare anche rifiuti 401, metodi 405
ed eccezioni non gestite; queste ultime mantengono la propagazione attuale
e sono classificate 500 nel log. La scrittura dei log non deve causare errori
applicativi né duplicare record attraverso il logger root.

## Implementazione e prove

1. Aggiungere il wrapper in `mcp-backend/functions/utils/http_observability.py`
   e i test in `tests/unit/utils/test_http_observability.py`.
2. Integrarlo in `api/decorators/__init__.py`, all'interno del wrapper Firebase
   ma all'esterno dell'autenticazione admin. Stessi nomi esportati e permessi.
3. Provare successi, risposte tuple/Response, errori 400/401/404/405/500,
   tempi non negativi, UUID validi/distinti e campi JSON limitati alla lista.
   Inserire valori sentinella sensibili in richiesta/eccezione e provare che
   non compaiano nei nuovi log. Provare fallimenti del logging senza alterare
   risposta o eccezione originale.
4. Eseguire test mirati durante il lavoro; una verifica finale backend completa,
   gate contratti e smoke emulatori. La CI ripete l'intera pipeline.
5. Unica review indipendente Sol high su privacy, autenticazione e compatibilità;
   commit e PR. Aggiornare questo piano con le evidenze, senza rapporti duplicati.

## Criterio di completamento e limiti

I test provano un solo record per invocazione, permessi invariati e nessuna
esposizione dei dati sentinella. Smoke e CI verdi prima dell'integrazione.

Esclusi: tempi delle singole query/provider, conteggi Firestore, dashboard,
billing export, soglie di allarme e ottimizzazioni. Non copre richieste
rifiutate dalla piattaforma o CORS prima dell'ingresso negli handler.
Il request ID non viene ancora propagato ai log preesistenti dei servizi;
per eccezioni non gestite resta disponibile nel log, non nella risposta.
Rollback: revert del commit, senza migrazioni o cambi di configurazione cloud.

Decisione implementativa: usare `after_this_request` di Flask per misurare
la risposta effettiva e aggiungere il request ID, preservando il tipo di ritorno
originale dei controller, usato anche dai test esistenti. Eccezioni non gestite
registrate una sola volta prima della propagazione. JSON scritto direttamente
su stdout, senza handler aggiuntivi o propagazione nel logger root.

Lo smoke HTTP esistente verifica anche presenza, formato UUIDv4 e unicità
di X-Request-ID, con due regressioni del verificatore RED→GREEN.

## Evidenze locali finali

- RED: 23 nuovi casi backend prima del wrapper; GREEN: 23/23.
- Suite backend completa: 709 passati; warning HarfBuzz preesistente.
- RED: 2 casi HTTP su ID mancanti/ripetuti; GREEN: suite frontend 42/42.
- Gate: 126 riferimenti, 128 export HTTP, zero eccezioni e zero errori.
- Lint JavaScript mirato, validatore Firebase e scanner repository passati.
- Prova Firebase reale eseguita dal proprietario: PASS e exit 0. Il log
  riportato include record JSON per i rifiuti 401; il verificatore HTTP ha
  controllato ID validi e distinti. Evidenza owner-reported, non esecuzione
  indipendente dell’agente.
- Review indipendente Sol high: pulita, nessun rilievo. Rieseguiti dal
  revisore 23 test backend mirati e 9 test del verificatore HTTP.
- CI remota WS3: [run 7](https://github.com/Vittorix99/mcp-website/actions/runs/41735828308)
  tutta verde; PR #4 integrata dal proprietario in `main` (`b93b742`).
  Nessun deploy eseguito.
- Non ripetuta la build frontend locale: codice UI e fixture di build invariati;
  la CI esegue comunque la pipeline completa.


## Seguito circoscritto — riepilogo offline dei log

`scripts/observability/summarize_requests.py` legge JSONL WS3 oppure stdout
emulatori (prefisso `> `), raggruppa per ambiente e funzione e restituisce
richieste, conteggi 4xx/5xx, p50/p95/p99 e massimo in millisecondi. Percentili
nearest-rank; il numero di campioni resta visibile. ID duplicati non aumentano
le richieste; duplicati discordanti e record invalidi fanno fallire il comando
senza stampare il contenuto. Altri log vengono ignorati; un input senza record
non produce un falso successo. Nessuna rete, dipendenza o modifica applicativa.

Uso dalla radice, con un log già salvato:

```sh
.venv/bin/python scripts/observability/summarize_requests.py /percorso/log-emulatori.txt
```

Sono supportati anche stdin con `-` e JSONL grezzo. Non legge direttamente
export Cloud Logging annidati o l'intero log di un job CI. Gli ambienti non
vengono mescolati; campi extra come email/body non compaiono nel report.
I conteggi 4xx/5xx includono le prove negative intenzionali dei test.
Campioni degli emulatori e percentili con pochi dati non sono una misura
rappresentativa delle prestazioni o dei costi di produzione.

Verifica: 17 test mirati RED prima del codice, GREEN dopo. Prova con record
estratti dalla CI reale WS3: 22 richieste e 6 gruppi API, ambiente `test`.
CI del riepilogo offline: run 8 completata con successo; PR #5 integrata
dal proprietario in `main` (`146b3c68`). Nessun codice HTTP modificato.


## Prossimo blocco proposto — tempi PayPal e MailerSend

Stato: approvato dal proprietario in chat il 2026-11-04. Scopo: collegare il tempo delle chiamate SDK al request ID
HTTP, distinguendolo dal tempo totale già registrato. Nessuna chiamata reale
aggiuntiva e nessuna attivazione di provider.

- Riutilizzare il writer JSON con un contesto temporale condiviso. Propagare
  il request ID durante l'esecuzione sincrona tramite ContextVar, ripristinato
  anche su eccezione; fuori da una richiesta usare `null`, senza ID inventati.
- Instrumentare soltanto i confini SDK esistenti: `SdkPayPalGateway.create_order`,
  `SdkPayPalGateway.capture_order` e `MailerSendRoutes.send_email`.
- Nuovi record `dependency_completed`: ambiente, request ID, provider,
  operazione costante, durata, stato HTTP quando disponibile e categoria di
  esito. Vietati URL, ordine/pagamento ID, destinatari, messaggi d'errore,
  payload e credenziali. I record delle chiamate API restano compatibili.
- Preservare argomenti SDK, timeout, ritorni, eccezioni e chiavi di idempotenza.
  Nessun nuovo retry o pagamento/invio prodotto dalla strumentazione.
- Test mirati con controller/client finti: successi, errori restituiti,
  eccezioni, ID correlati e separati tra richieste, contesto ripristinato,
  log senza sentinelle sensibili e guasti del writer senza effetti applicativi.
- Verifica finale backend completa e smoke emulatori; una sola review finale
  Sol high perché vengono toccati confini di pagamenti e dati personali.
  Evidenze aggiornate qui, commit e PR, senza rapporti separati.

Limiti: emulatori e stub provano l'instrumentazione, non la latenza reale
PayPal/MailerSend. Questa si misurerà in staging dopo il gate cloud.
Sono esclusi Firestore, dashboard, billing export e modifiche al riepilogo
CLI, che continua a leggere soltanto i record HTTP di completamento.

Decisione del proprietario (2026-11-04): l'estensione di
`summarize_requests.py` ai record `dependency_completed` è rinviata a un
blocco separato, da fare quando esisteranno misure reali in staging. Nel
frattempo i record si leggono direttamente nel log.

Nota di implementazione: `send_email` cattura già le eccezioni SDK e restituisce
un esito, quindi i suoi fallimenti sono registrati come `error`; `exception`
resta per PayPal, dove l'eccezione risale al chiamante.

La durata di `send_email` include la costruzione del messaggio, la lettura
degli allegati e, in caso di errore, il log esterno: in errore è un po'
sovrastimata rispetto al solo `emails.send`. Differenza accettata e nota.

Review indipendente (sotto-agente, modello predefinito dell'host, non
`gpt-6.1-sol`): nessun Critical né Important; 5 Minor. Corretti: `classify`
isolata dal risultato, firma posizionale di `send_email` ripristinata, test su
`response_code` delle eccezioni, su guasti di writer/impostazioni e sul
risultato con classificazione fallita. Verifica: 739 test unitari passati.
Smoke emulatori non eseguito dall'agente.



## Blocco 4 — conteggi Firestore per richiesta (2026-11-22)

Stato: approvato dal proprietario in chat il 2026-11-22 ("completiamo WS3"). Il record `http_request_completed` ha ora
quattro campi interi: `firestore_reads`, `firestore_writes`, `firestore_deletes`, `firestore_aggregations`. Nessun id,
percorso o dato: solo numeri.

- Punto di conteggio unico: i metodi gapic del client (`run_query`, `batch_get_documents`, `get_document`,
  `list_documents`, `run_aggregation_query`, `commit`, `batch_write`), installati in `initialize_firebase`
  (`utils/firestore_observability.py`). Nessuna modifica a repository o servizi.
- Letture = documenti restituiti (anche "missing" in `get_all`); scritture e cancellazioni contate dopo il successo del
  commit; aggregazioni contate per chiamata. Se l'installazione fallisce viene scritto un solo
  `firestore_counters_unavailable`, così "contatori assenti" non si legge come "zero operazioni".
- Limiti noti (anche nel docstring): una query senza documenti è fatturata 1 lettura e qui vale 0; thread senza
  contesto copiato, BulkWriter, client asincrono, `execute_pipeline`, `partition_query` e `list_collection_ids` non
  sono contati; trigger e job fuori da richieste HTTP non sono contati; i numeri approssimano le categorie di costo,
  non sono la fattura. Dipende dall'attributo privato `Client._firestore_api`: un test con il client reale
  segnala un rinominato dell'SDK.
- Evidenze: RED 9 test, poi GREEN; 14 test dedicati più i campi attesi del record HTTP. Prova con l'SDK reale
  sull'emulatore Firestore: 12 scenari corretti (set, get anche mancante, stream, filtri, query vuota, `get_all`, count,
  update, batch con delete, transazione, delete). Suite backend 1429 passati, tooling 120, test API sull'emulatore
  522 passati. Revisione indipendente (Opus 5.5 medium): nessun P1; due P2 (guardia sull'SDK reale e segnalazione
  di installazione fallita) e test P3 corretti.
- `summarize_requests.py` legge i nuovi campi (blocco 2, punto 1): per funzione aggiunge `firestore_samples` e, per reads/writes/deletes/aggregations, total, p50, p95 e max per richiesta. I record senza contatori non contano come zero; contatori parziali o non validi fanno fallire il comando. Benchmark harness e `dependency_completed` restano rinviati.

## Blocco 5 — valori di partenza e colli di bottiglia dell'admin (2026-11-29)

Stato: approvato dal proprietario in chat il 2026-11-29 ("chiudi WS3"), prima di WS5.

**Strumenti ripetibili**
- `scripts/observability/summarize_requests.py`: p50/p95 e letture dai record `http_request_completed`.
- `scripts/observability/probe_cold_start.py --environment production`: prima e seconda risposta delle funzioni admin,
  senza credenziali (401, nessuna lettura).
- `scripts/staging/test_emulator.py --benchmark`: letture, tempo e dimensione di ogni GET admin sul corpus sintetico
  completo (4000 soci, 50 eventi, 53749 documenti) su emulatore; esito in `.local/staging/admin-benchmark.json`.

**Avvio a freddo (produzione, 29/11/2026, 12 funzioni chiamate insieme, 0,333 vCPU, concorrenza 1, min 0).** Prima
risposta 10,3-12,7 s, seconda 0,18-0,26 s. E il costo dominante di oggi.

**Letture per richiesta sul corpus sintetico** (tempo = emulatore locale, solo per ordinare)

| Endpoint | Letture | Tempo | Risposta | Usato da |
|---|---:|---:|---:|---|
| `admin_get_dashboard_kpis` | 92197 | 10,1 s | 0,2 KB | nessun chiamante nel frontend |
| `admin_get_general_stats` | 33115 | 2,9 s | 2,4 KB | nessun chiamante nel frontend |
| `admin_get_all_events` | 21801 | 2,2 s | 22 KB | eventi, analytics, campagne, optin, album |
| `get_memberships_report` | 9134 | 23,9 s | 638 KB | soci (report) |
| `admin_get_event_funnel` | 8609 | 0,7 s | 0,3 KB | analytics, dettaglio evento |
| `get_all_purchases` | 7061 | 0,6 s | 4070 KB | acquisti, dettaglio evento, codici sconto |
| `admin_get_entrance_flow` | 6909 | 0,7 s | 2,4 KB | analytics |
| `admin_get_revenue_breakdown` | 5701 | 0,5 s | 0,3 KB | analytics |
| altre analisi (retention, eta, genere, trend) | circa 4000 | 0,4 s | <1 KB | analytics |
| `admin_get_event_by_id` | 4001 | 0,3 s | 0,4 KB | dettaglio acquisto e sconti |
| `get_memberships` | 3200 | 0,4 s | 2693 KB | soci, dettaglio evento |

Produzione (conteggi del 29/11): 1308 soci, 12 eventi, 1366 acquisti, 241 ordini, 1906 partecipanti, 635 scansioni.

**Letto dal codice, non misurato nel browser**
- Analytics carica prima gli eventi e poi nove chiamate in parallelo su funzioni diverse: da fredde sono due attese in
  serie.
- Il dettaglio evento scarica tutti i soci e tutti gli acquisti e filtra nel browser.

**Non misurato:** tempo degli handler admin con dati di produzione (nessun traffico admin autenticato dopo la
migrazione: si legge con `summarize_requests.py` quando l'owner usa l'admin); chiamate a Sender e altri provider.

**Ancora aperti per chiudere WS3:** cruscotto e allarmi (scritture cloud, richiedono ok dell'owner), esportazione dei
costi dalla console di fatturazione (owner). Deviazione dal piano: la misura delle letture e su emulatore, non su
staging (letture esatte, nessuna scrittura cloud).

## Blocco 6 — cruscotto, allarmi e stato di WS3 (2026-11-30)

Stato: preparato in locale su richiesta dell'owner; nessuna scrittura cloud. Uso, soglie, attivazione ed esportazione
dei costi: [catalogo risorse, Osservabilità e costi](../../operations/ENVIRONMENT_RESOURCE_CATALOG.md#osservabilità-e-costi-ws3).

| Voce WS3 | Stato | Evidenza |
|---|---|---|
| Request ID | fatto (HTTP) | `utils/http_observability.py`; 762 record in produzione 28-30/11. Trigger e job senza ID |
| Log strutturati | parziale | record HTTP e dipendenze in JSON; log applicativi senza livello, INFO scartati in produzione |
| Tempi endpoint | fatto | `duration_ms`, `summarize_requests.py` provato su export di produzione |
| Tempi dipendenze | parziale | `dependency_completed` solo PayPal e MailerSend |
| Operazioni Firestore | fatto | 762/762 record con contatori `firestore_*` |
| Benchmark | fatto in locale | `test_emulator.py --benchmark`, risultati nel blocco 5; non rieseguito il 30/11 |
| Cruscotto | pronto, non applicato | `scripts/observability/monitoring/dashboard.json` |
| Soglie di allarme | pronte, non applicate | 7 file in `monitoring/alerts/` |
| Esportazione costi | mancante | azione owner in console |
| Tempi admin con traffico reale | mancante | una sola richiesta admin autenticata al 30/11 |

Evidenze locali del 30/11: `test_monitoring_definitions.py` 24 casi; `scripts/tests` 286 PASS (Node 22);
`scripts/test-unit.sh` 1455 PASS; scanner segreti 0 rilievi; `--check` sulla produzione: filtri accettati; definizioni
conformi allo schema pubblico dell'API. Revisione indipendente non eseguita.


## Riconciliazione del 01/12/2026

Sola lettura: dashboard `MCP - Operazioni` presente, zero allarmi e canali; dataset `billing_export`
presente ma vuoto. La console Billing conferma Standard usage cost disattivato. Destinatario notifiche
scelto dall'owner, mantenuto fuori git. Non sono state create risorse o cambiate impostazioni.

Dopo il completamento della release46635307749 (12:21:25UTC), campione HTTP200 limitato1000record:
39record restituiti. Durate dell'app e contatori, non misure browser o startup:

| Endpoint | Campioni | p50 ms | p95 ms | Doc mediani | Aggregazioni mediane |
|---|---:|---:|---:|---:|---:|
| admin_get_all_events |22|345,815|832,886|13|13|
| get_all_purchases |7|825,144|2909,679|1385|0|
| get_memberships |10|1389,539|1531,135|698|0|

I campioni sono piccoli e possono contenere filtri diversi. Non rappresentano SLA o confronti causali
prima/dopo. Record e riepilogo locali in `.local/admin-authenticated-after-release-46635307749.json`
e `.local/admin-authenticated-after-release-summary.json`; nessun dato anagrafico nel documento.

## Misura con traffico reale del 01/12/2026 (produzione)

Finestra: dal termine del rilascio 46635307749 (12:21:25 UTC) alle 17:23 UTC circa; 337 record applicativi (324 risposte
200, 1 201, 7 400, 5 401), tutti abbinati al log di richiesta Cloud Run per istanza, stato, metodo e orario di fine.
Solo risposte 2xx. **Prima** = prima richiesta registrata da quell'istanza; **app** = `duration_ms` dell'handler;
**totale** = latenza del log di piattaforma. Millisecondi, percentili nearest-rank.

| Funzione | Prime | App p50 | Totale p50 | Totale max | Calde | App p50 | App p95 | Letture p50 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `get_memberships` | 5 | 513 | 5243 | 5496 | 14 | 1488 | 1979 | 698 |
| `get_all_purchases` | 5 | 825 | 4045 | 5822 | 7 | 2764 | 3241 | 1385 |
| `admin_get_all_events` | 5 | 752 | 3297 | 4858 | 29 | 330 | 651 | 13 |
| `create_order_event` | 1 | 1926 | 11202 | 11202 | 0 | — | — | 55 |
| `capture_order_event` | 1 | 3382 | 12422 | 12422 | 0 | — | — | 177 |
| `get_next_event` | 8 | 204 | 5251 | 16301 | 30 | 87 | 194 | 13 |
| `get_setting` | 15 | 147 | 6182 | 13366 | 25 | 63 | 207 | 1 |

- Sulla prima richiesta la maggior parte dell'attesa precede l'handler (avvio istanza; 154 log di avvio nella finestra).
  La quota dovuta agli import in cloud non e stata isolata.
- A caldo le liste complete restano le piu lente: acquisti circa 2,8 s, soci circa 1,5 s.
- Un solo campione per i due passi del checkout (11-12 s): indizio da confermare, non una statistica.
- Limiti: campioni piccoli, filtri diversi tra le richieste, preflight `OPTIONS` non analizzati, tempi di rete e browser
  esclusi. Analisi eseguita con uno script temporaneo non versionato.

### Pagina del singolo socio

Due aperture reali (13:46 e 14:24 UTC), tutte le funzioni a freddo, dai log di richiesta:

| Apertura | `get_membership` | poi, in parallelo: acquisti / eventi | Dal primo GET all'ultima risposta |
|---|---:|---:|---:|
| 13:46 | 6,55 s | 6,63 / 7,25 s | 14,4 s |
| 14:24 | 6,67 s | 7,66 / 7,23 s | 14,9 s |

Alla misura, `loadOne` in `hooks/useAdminMemberships.js` avviava acquisti ed eventi solo dopo i dati base: due attese a
freddo in serie. Ora le tre richieste partono insieme e i dati base compaiono comunque per primi
(`tests/admin-member-loading.test.cjs`). Il totale a freddo dovrebbe avvicinarsi alla richiesta piu lenta (7-8 s
stimati): da rimisurare dopo il rilascio. Coordinato con WS9 il 01/12, nessun conflitto.
