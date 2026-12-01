# Catalogo ambienti e risorse — Core WS1

**Stato aggiornato al 2026-11-13:** CI della PR #11 passata (offline/emulatori/build fixture). Il ramo prepara binding e workflow release disabilitati per default; attivazione e verifica cloud restano aperte. Nessuna mutazione cloud è autorizzata dalla sola presenza di questo catalogo. Piano e riscontri correnti in [CREDENTIAL_TRANSITION.md](CREDENTIAL_TRANSITION.md#piano-operativo-segreti-e-deploy-automatici--2026-11-13).

Questo catalogo riporta valori non segreti presenti nel catalogo runtime tracciato e nella policy frontend. Vittorio Di Giorgio ha confermato il 25 ottobre 2026 di essere l'unico sviluppatore e avere accesso a tutti i servizi: è il referente per completare l'inventario. Le indicazioni di owner mancante nelle tabelle restano richieste di associazione alle singole risorse, non di individuazione di un altro responsabile. Gli identificativi di account provider e le conferme operative non risultano verificabili dal repository: sono **blocked before staging activation**. Le configurazioni di staging e produzione sono riferimenti di policy, non prova di risorse verificate.

## Ambienti Firebase e applicazione

| Ambiente | Progetto Firebase | Bucket | Backend URL | Origini consentite | Credenziali | Dati e uso |
|---|---|---|---|---|---|---|
| `local` | `demo-mcp-local` | `demo-mcp-local.appspot.com` | `http://127.0.0.1:5001` | `http://localhost:3000`, `http://127.0.0.1:3000` | Emulatori su loopback; nessun JSON service account | Dati locali/emulati; non usare dati cloud |
| `test` | `demo-mcp-test` | `demo-mcp-test.appspot.com` | `http://127.0.0.1:5001` | `http://localhost:3000`, `http://127.0.0.1:3000` | Emulatori su loopback; nessun JSON service account | Dati sintetici di test; non usare dati cloud |
| `staging` | `mcp-website-dev-39539` | `mcp-website-dev-39539.appspot.com` | `https://us-central1-mcp-website-dev-39539.cloudfunctions.net` | `https://mcp-website-dev-39539.web.app` | ADC a runtime, solo dopo autorizzazione separata | Preservare dati, utenti Auth, oggetti Storage e identificativi provider esistenti; nessuna mutazione in Core WS1 |
| `production` | `mcp-website-2a1ad` | `mcp-website-2a1ad.firebasestorage.app` | `https://us-central1-mcp-website-2a1ad.cloudfunctions.net` | `https://musiconnectingpeople.com`, `https://mcp-website-2a1ad.web.app` | ADC a runtime; prova operativa differita al gate produzione | Dati di produzione; operazioni e deployment esclusi da Core WS1 |

Gli host emulatori di `local` e `test` sono Firestore `127.0.0.1:8080`, Auth `127.0.0.1:9099`, Storage `127.0.0.1:9199` e Pub/Sub `127.0.0.1:8085`. Le origini sopra sono quelle ammesse dalla policy runtime; `cors` nel backend è configurato separatamente con wildcard nel codice osservato e non costituisce una conferma di origini operative.

## Provider

| Provider | local / test | staging | production | Account/identità e proprietario |
|---|---|---|---|---|
| PayPal | `fake` | `sandbox` | `live` | ID account non presente nei riferimenti tracciati: **blocked before staging activation**. Referente: Vittorio Di Giorgio. |
| MailerSend (`mail`) | `fake` | `disabled` (invio staging richiede allowlist esplicita) | `live` | Account e mittente da confermare: **blocked before staging activation**. Referente: Vittorio Di Giorgio. |
| Sender.net | `disabled` | `disabled` | `disabled` | Servizio non pagato e sospeso su conferma del proprietario; non riattivare. Eventuale futura proprietà: **blocked before staging activation**. |
| Pass2U | `fake` | `disabled` | `live` | Account non presente nei riferimenti tracciati: **blocked before staging activation**. Referente: Vittorio Di Giorgio. |
| Genderize.io (`gender`) | `fake` | `fake` | `disabled` | Identificativo account non richiesto dalla configurazione attuale; qualsiasi attivazione staging resta **blocked before staging activation**. |
| SoundCloud | `fake` | `fake` | `live` | Account/identità non presenti nei riferimenti tracciati: **blocked before staging activation**. Referente: Vittorio Di Giorgio. |

La sola presenza di una chiave non abilita un provider. Sender è disabilitato in tutti gli ambienti e il relativo codice rimane disponibile per test offline; la sospensione riguarda il servizio, non autorizza eliminazioni o revoche.

## Responsabilità e conferme mancanti

| Voce | Stato |
|---|---|
| Ruolo responsabile dei progetti, bucket e origini staging | Vittorio Di Giorgio, confermato dal proprietario |
| Ruolo responsabile degli account provider e mittente staging | Vittorio Di Giorgio; identità e mittente da confermare |
| Conferma di progetto, bucket, URL e origini effettivamente attivi | **blocked before staging activation** |
| Inventario non segreto di account/identità provider | **blocked before staging activation** |
| Inventario e policy di accesso/audit Doppler | Da completare prima dell'attivazione di workflow cloud; Doppler resta l'iniettore transitorio durante WS1 |

## Evidenza tracciata

- `mcp-backend/functions/config/environment_catalog.json`: progetti, bucket, backend URL, origini, emulatori, modalità provider e credenziali runtime.
- `mcp-backend/functions/config/runtime_settings.py`: validazione fail-closed di ambienti, provider e URL; Sender attivo viene rifiutato.
- `mcp-website/config/runtime-policy.cjs`: validazione della configurazione pubblica frontend, progetti/bucket, backend, emulatori e PayPal.
- `mcp-backend/functions/config/firebase_config.py`: emulatori in locale/test e ADC per cloud.
- `docs/superpowers/specs/2026-10-24-ws1-environment-provider-safety-design.md`, sezioni 7.3, 9 e 23: fonti, modalità provider e sospensione Sender.

## Inventario variabili di deployment

La tabella descrive i nomi letti dalla configurazione tracciata, non la presenza
né la verifica di valori nei sistemi di deployment. I valori fissi di progetto,
bucket e backend restano definiti dal catalogo sopra.

| Variabile | Categoria / destinazione | Differenze staging / produzione |
|---|---|---|
| `MCP_ENV`, `*_MODE`, `BACKEND_URL`, `ALLOWED_ORIGINS`, `MAIL_ALLOWED_RECIPIENTS`, `MAILERSEND_FROM_EMAIL`, `MAILERSEND_FROM_NAME` | Backend environment; modalità e URL vincolati dalla policy | `MCP_ENV=staging` o `production`; PayPal sandbox/live. Mail e Pass2U disabilitati in staging: nessuna chiave attiva richiesta per default. |
| `GCLOUD_PROJECT`, `GOOGLE_CLOUD_PROJECT`, `FIREBASE_PROJECT_ID`, `STORAGE_BUCKET`, `FIREBASE_CONFIG` | Backend environment; devono corrispondere al catalogo | Valori attesi specifici per ciascun ambiente; URL e origini cloud sono fissi. |
| `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `STORAGE_EMULATOR_HOST`, `PUBSUB_EMULATOR_HOST`, `FUNCTIONS_EMULATOR`, `FIREBASE_EMULATOR_HUB` | Backend environment, solo local/test | Emulatori rifiutati in staging/produzione. JSON legacy service account rifiutati. `GOOGLE_APPLICATION_CREDENTIALS` vietato in local/test; discovery/deploy cloud usa ADC WIF effimero, runtime cloud l'identità gestita. |
| `PAYPAL_CLIENT_ID`, `PAYPAL_LIVE_CLIENT_ID` | Backend environment e PayPal client identifier pubblico; `NEXT_PUBLIC_PAYPAL_CLIENT_ID` / `NEXT_PUBLIC_PAYPAL_LIVE_CLIENT_ID` sono frontend build e pubblici | Staging usa solo ID sandbox; ID live solo produzione. |
| `PAYPAL_CLIENT_SECRET`, `PAYPAL_LIVE_CLIENT_SECRET` | Backend environment, privati | Segreto sandbox staging e live produzione; variabili live rifiutate fuori produzione. |
| `MAILERSEND_API_KEY`, `PASS2U_API_KEY` | Backend environment, private | MailerSend e Pass2U disabilitati in staging, live in produzione. |
| `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET` | Backend environment; client ID è configurazione backend, non automaticamente esposto nel browser; secret privato | Fake in staging, live in produzione. |
| `GENDER_API_KEY` | Backend environment, privata | Gender fake in staging, disabilitato in produzione. |
| `SENDER_API_KEY`, `SENDER_WEBHOOK_SECRET` | Backend environment, private | Sender disabilitato in tutti gli ambienti; non servono segreti attivi per default. Ogni modalità diversa da disabled è rifiutata. |
| `NEXT_PUBLIC_ENV`, `NEXT_PUBLIC_BASE_URL` / `BACKEND_BASE_URL`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Frontend build; configurazione pubblica | Project, bucket, auth domain e backend devono corrispondere all'ambiente. Release richiede API key e app ID Firebase pubblici. |
| `NEXT_PUBLIC_AUTH_EMULATOR_HOST`, `NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST`, `NEXT_PUBLIC_STORAGE_EMULATOR_HOST`, `NEXT_PUBLIC_FUNCTIONS_EMULATOR_HOST`, `NEXT_PUBLIC_PAYPAL_ENV` | Frontend build; host emulatori solo local/test, modalità PayPal pubblica | Emulatori assenti in cloud; PayPal sandbox in staging e production/live in produzione. |
| `WIF_PROVIDER`, `DEPLOY_SERVICE_ACCOUNT` | Variabili pubbliche GitHub Environment, riferimenti usati dai template workflow; non sono JSON service account | Devono essere configurate nell'environment GitHub corrispondente; la loro presenza e i relativi target non risultano verificati qui. |

`build-safe.mjs` trasferisce nel build release solo le variabili `NEXT_PUBLIC_*`
validate; il backend acquisisce le credenziali runtime dall'ambiente. I segreti
privati sono destinati a Secret Manager/runtime injection quando questa verrà
configurata. `WIF_PROVIDER` e `DEPLOY_SERVICE_ACCOUNT` sono riferimenti di
configurazione GitHub, non segreti. Questo inventario non conferma risorse cloud
né l'effettiva configurazione di GitHub Environments o Secret Manager.



## Riscontro metadati del 2026-11-13

Lettura GitHub: nessun Environment, variabile Actions repository o secret
Actions repository configurato. Lettura Google Cloud staging: nessun workload
identity pool globale. Questo non inventaria i valori Doppler o Secret Manager,
non verifica account provider e non abilita deploy. Nessuna credenziale letta
o modificata. L'attivazione richiede il piano IAM e le prove del documento di
transizione; il catalogo runtime non sostituisce la verifica delle risorse.

## Osservabilità e costi (WS3)

**Modifiche del 01/12/2026 sera, autorizzate dall'owner:** abilitata in produzione `billingbudgets.googleapis.com`;
al budget `Firebase Project mcp-website-2a1ad` (25 EUR al mese, solo avvisi, destinatari predefiniti dell'account)
aggiunta la soglia 100% sulla spesa prevista, oltre a 50/90/100% sulla spesa effettiva. Importo invariato: senza export
non ci sono dati per ridimensionarlo, da rivedere dopo 30 giorni. Staging usa un altro account di fatturazione, budget
15 EUR, non modificato. Billing export ancora da attivare in console.

**Lettura del 01/12/2026, ore 17:21 UTC (precedente alle modifiche sopra, API in sola lettura):**

| Risorsa | Produzione | Staging |
|---|---|---|
| Cruscotto `MCP - Operazioni` | presente, 16 pannelli, uguale al file nel repository | assente |
| Allarmi, canali di notifica, uptime check, metriche da log | nessuno | nessuno |
| Dataset `billing_export` (EU, creato il 30/11) | vuoto, nessuna tabella | non controllato |
| Budget | non leggibile: Cloud Billing Budget API disattivata, non abilitata | non controllato |

`--check` sulla produzione: filtri di cruscotto e allarmi accettati. Corrispondenze in 30 giorni: memoria 47,
pagamenti 4, job pianificati 54, trigger rifiutati 32, email 0. Dal 29/11 solo 4 di memoria (sito a 256 MiB, ultima il
30/11 alle 01:44 UTC): all'attivazione oggi non risultano guasti recenti degli altri tipi.

**Riconciliazione verificata 01/12/2026:** in produzione esiste il cruscotto `MCP - Operazioni`;
nessun allarme e nessun canale di notifica. Il dataset `billing_export` esiste ma non ha tabelle.
La console Billing mostra **Standard usage cost disattivato**; controllo eseguito in sola lettura,
nessuna impostazione modificata. Destinazione notifiche scelta dall'owner e conservata solo localmente.
La lettura storica del 30/11 riportata sotto non rappresenta piu l'inventario attuale.

Lettura del 30/11/2026, produzione e staging: nessun cruscotto, allarme, canale di notifica, uptime check, metrica da
log, sink aggiuntivo o dataset BigQuery. API Monitoring, Logging e BigQuery abilitate, fatturazione attiva. Le
definizioni sotto sono nel repository, **non ancora applicate**.

### Definizioni e comando

- `scripts/observability/monitoring/dashboard.json`: richieste e 5xx, latenza p95 (checkout e admin), memoria, tempo
  istanza, letture e scritture Firestore, log di PayPal/MailerSend, richieste admin e un pannello per ogni allarme da log.
- `scripts/observability/monitoring/alerts/`: un file per allarme. Nessuna metrica da log necessaria.
- `scripts/observability/apply_monitoring.py`: senza opzioni è una prova a secco (solo file locali). Rieseguirlo
  aggiorna le stesse risorse (allarmi per etichetta `mcp_key`, cruscotto per nome); non elimina nulla e non riattiva un
  allarme disattivato. `--notification-channel` sostituisce i canali di tutti gli allarmi.

```sh
P=mcp-website-2a1ad
# macOS, se Python segnala CERTIFICATE_VERIFY_FAILED: export SSL_CERT_FILE=/etc/ssl/cert.pem
python3 scripts/observability/apply_monitoring.py --project $P                  # prova a secco
python3 scripts/observability/apply_monitoring.py --project $P --check          # sola lettura: filtri e conteggi
python3 scripts/observability/apply_monitoring.py --project $P --list-channels  # nome e tipo dei canali
python3 scripts/observability/apply_monitoring.py --project $P --apply --only dashboard
python3 scripts/observability/apply_monitoring.py --project $P --apply --notification-channel projects/$P/notificationChannels/ID
```

Con il Python di python.org su macOS può servire `SSL_CERT_FILE=/etc/ssl/cert.pem`. Serve un login `gcloud` con
permessi di scrittura su Monitoring e sulla configurazione di Logging (Owner li include).

### Ordine di attivazione (scritture cloud, ognuna con ok dell'owner)

1. Cruscotto in produzione (`--only dashboard`).
2. Canale email, creato dall'owner in console: Monitoring → Alerting → Edit notification channels → Email → Add new.
3. Allarmi, **dopo il rilascio della memoria del sito a 512 MiB** (PR #69): prima, ogni memoria esaurita notifica.
4. Staging solo se serve: richiede un proprio canale.

Per annullare: disattivare o eliminare da console le risorse `MCP - ...`.

### Allarmi e soglie

Dati di produzione 31/10-30/11/2026 (`--check` e Monitoring API). Con traffico quasi nullo le condizioni sono a
conteggio: basta un evento. Gli incidenti si chiudono 30 minuti dopo l'ultimo evento.

| Chiave | Scatta quando | Osservato in 30 giorni | Notifiche al massimo |
|---|---|---|---|
| `http-5xx` | almeno una risposta 5xx per servizio in 15 minuti | 128 richieste, tutte prima del 29/11 (56 dai due job rotti) | per incidente |
| `out-of-memory` | log di sistema "Memory limit of" / "too much memory" | 50; dal 29/11 4, tutte del sito a 256 MiB | 1 all'ora |
| `scheduled-job-failures` | errore di Cloud Scheduler o ricostruzione analytics fallita | 56, tutti prima del 29/11 | 1 all'ora |
| `payment-failures` | PayPal senza successo; cattura 4xx (esclusi 404, 405) o 5xx; creazione o recupero ordine 5xx | 4 voci, due tentativi della prova live del 28/11 | 1 ogni 5 minuti |
| `ticket-email-failures` | invio MailerSend fallito fuori dalle tessere; errori biglietto, invito, location | 0; lo stesso selettore trova l'invio riuscito di `on-participant-created` | 1 ogni 15 minuti |
| `membership-email-failures` | invio tessera fallito (creazione, rinnovo, reinvio) | 0; nessun invio tessera nei log del periodo | 1 ogni 15 minuti |
| `trigger-delivery-rejected` | un trigger Firestore risponde 401, 403 o 429 alla consegna | 32 risposte 403 il 28/11 21:00-21:03: eventi persi senza errore applicativo | 1 ogni 15 minuti |

**Logger in produzione** (formato riprodotto in locale con `LOG_EXECUTION_ID=true`, come sui servizi): i messaggi sotto
WARNING non arrivano; gli altri arrivano in `textPayload` (le righe JSON in `jsonPayload`) senza livello né nome del logger. Per questo gli
allarmi cercano il testo, e un test fallisce se un messaggio cercato cambia. `log_failed_ticket_email` ora scrive in
ERROR (prima INFO, invisibile). Il messaggio e l'ERROR valgono dal prossimo rilascio backend.

**Non coperto:** sito irraggiungibile senza traffico (nessun uptime check); job pianificato che non parte affatto;
email accettate da MailerSend e poi respinte; tempi di Pass2U, SoundCloud e Storage. Una cattura con corpo non valido
inviata da terzi fa scattare l'allarme pagamenti.

Limiti noti (revisione del 30/11): un acquisto bloccato con 409 (capienza non configurata) o 400 (quota annuale
mancante, possibile al 1° gennaio) non fa scattare allarmi; l'invio massivo della location ha un tempo massimo di 60 s e
con molti destinatari può interrompersi senza errore dedicato. Anche una carta rifiutata genera l'allarme pagamenti, e
un errore email dei moduli pubblici quello dei biglietti.

### Tempi admin con traffico reale

Al 30/11 una sola richiesta admin autenticata nei log (`admin_get_dashboard_snapshot`, 141 ms, 1 lettura): da
rimisurare dopo l'uso dell'admin.

```sh
gcloud logging read 'jsonPayload.event="http_request_completed"' --project=mcp-website-2a1ad --freshness=7d \
  --limit=20000 --format=json \
  | python3 -c 'import json,sys; [print(json.dumps(e["jsonPayload"])) for e in json.load(sys.stdin)]' \
  | python3 scripts/observability/summarize_requests.py -
```

### Esportazione dei costi (owner, console)

Serve Billing Account Costs Manager (o Administrator) e BigQuery User sul progetto del dataset.

1. BigQuery nel progetto `mcp-website-2a1ad` → Create dataset: ID `billing_export`, multi-regione **EU** (non
   modificabile; solo una multi-regione recupera mese corrente e precedente), scadenza tabelle disattivata.
2. Billing → account di fatturazione → Billing export → BigQuery export → **Standard usage cost** → Enable, progetto e
   dataset sopra → Save. Il dettaglio per risorsa (Detailed) è facoltativo, utile per il costo per funzione; il Pricing
   export non serve.
3. Attendere: primi dati in alcune ore, recupero fino a 5 giorni.
4. Budget gia verificato il 01/12 (vedi sopra); i 15 EUR delle note del 18/11 sono quelli di staging.

Costo atteso: dentro le quote gratuite di BigQuery (10 GiB di storage, 1 TiB di query al mese). L'export copre i progetti
dell'account scelto: quello di produzione ha il solo progetto di produzione. Costi mensili netti per progetto e servizio, nell'editor BigQuery:

```sql
SELECT invoice.month AS mese, project.id AS progetto, service.description AS servizio, currency,
  ROUND(SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)), 2) AS netto
FROM `mcp-website-2a1ad.billing_export.gcp_billing_export_v1_*`
GROUP BY mese, progetto, servizio, currency
ORDER BY mese DESC, netto DESC;
```

Per le voci di dettaglio aggiungere `sku.description` a selezione e raggruppamento.

**Costo di Monitoring** ([listino](https://cloud.google.com/products/observability/pricing), letto il 30/11/2026):
cruscotto gratuito; allarmi gratuiti fino almeno al 01/09/2027, poi 0,35 USD al mese per condizione (7 allarmi: circa
2,45 USD) più 0,50 USD per milione di punti letti dalla sola condizione 5xx.

**Non misurato:** costo reale per servizio (nessuna esportazione), recapito delle notifiche, accettazione dei JSON da
parte dell'API in scrittura (verificati solo contro lo schema pubblico).
