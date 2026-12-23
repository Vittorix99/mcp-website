# Flusso di rilascio

Stato: 29/11/2026. Il [rilascio incrementale](../superpowers/specs/2026-11-22-incremental-release-design.md)
(identità per componente, passo `plan`, deploy solo dei componenti cambiati) è attivo: staging parte a ogni merge su `main`,
produzione segue dopo staging e richiede l'approvazione di una persona. Dettagli e rischi aperti in
[Pipeline di produzione attiva](#pipeline-di-produzione-attiva-29112026).

## Policy approvata per le modalità di rilascio (30/11/2026)

Regole approvate dall'owner; implementazione sul ramo `feat/deterministic-release-routing`, revisionata e integrata con il blocco prestazioni admin nella #80. Il primo rollout segue il percorso normale. Nessun percorso nuovo è attivo finché la PR non viene unita.
La pipeline attiva e la PR #79 mantengono staging → approvazione → produzione.

| Condizione | Percorso |
|---|---|
| Solo documentazione o test, senza cambiamenti effettivamente distribuibili | Nessun deploy |
| Tutte le modifiche riguardano immagini, font, CSS o contenuti statici inclusi in una allowlist versionata | Rapido |
| Backend, logica frontend, dipendenze, configurazione, workflow, cancellazioni/rinomine, modifiche miste o casi non riconosciuti | Normale |
| Richiesta esplicita dell'owner per un rilascio statico verificato | Emergenza |

- Il confronto comprende tutte le modifiche rispetto alla produzione attuale, incluse quelle non ancora pubblicate; non solo il diff dell'ultima PR.
- Rapido ammesso solo se ogni modifica supera l'allowlist e nessuna condizione del percorso normale si applica. Una modifica di una riga ai pagamenti resta normale.
- Ogni caso dubbio o classificazione non verificabile segue il percorso normale, mantenendo tutti i blocchi dei controlli esistenti. Nessuna scelta rapida in assenza di prove.
- Normale: CI/emulatori → staging → PayPal Sandbox → approvazione produzione → produzione.
- Rapido ed emergenza saltano staging, conservando CI sul codice da pubblicare, review, approvazione produzione, snapshot, rollback e controlli dopo il deploy.
- Emergenza attivata solo dall'owner per quel rilascio; mai dedotta da titoli, etichette, urgenza percepita o dimensione del diff.

### Piano di implementazione approvato

- Classificatore `scripts/deployment/release_routing.py` e allowlist JSON versionata: usa il manifest dell'ultima run produzione riuscita, verifica la corrispondenza con entrambe le identità live e confronta l'intero intervallo git. Una provenienza incerta produce `normal`. Rinomine, cancellazioni, symlink e cambi di modalità dei file non sono rapidi.
- No-deploy limitato ai file non distribuiti: documentazione e `scripts/tests/`. I test sotto le sorgenti backend/sito restano normali finché fanno parte delle identità/pacchetti attuali. L'allowlist rapida iniziale copre CSS espliciti, immagini raster e font pubblici; esclude codice, SVG/HTML e configurazioni.
- `.github/workflows/release.yml`: dopo il gate CI instrada `none`, `normal`, `fast`; `emergency` è richiedibile solo con dispatch deploy dell'owner, SHA fissato dalla run e motivazione. Gli avvii manuali ordinari restano normali per applicare anche cambi di configurazione fuori git.
- Riutilizza `deploy-environment.yml`; la produzione richiede sempre il suo environment protetto. Il percorso rapido verifica i digest della configurazione contro il manifest di riferimento prima dell'autenticazione cloud e rifiuta un piano che includa backend o rotazione segreti. Nessun nuovo grant o ambiente cloud.
- Test RED/GREEN del classificatore, dei guard rapidi e della matrice di esecuzione del workflow: gate fallito/annullato, staging saltato intenzionalmente o fallito, modifiche pregresse nascoste, configurazione cambiata, owner/emergenza e input non validi. Una review Sol high finale del blocco, poi PR inizialmente separata dalla #79. Il 01/12 l'owner ha approvato il candidato integrato #80 (routing e prestazioni admin) e un unico rilascio normale con le correzioni #79 gia su main.

### Uso dei percorsi

- Su push di `main`, `route` sceglie automaticamente `none`, `normal` o `fast` dopo il gate CI. Non ci sono input, titoli o etichette che possano forzare `fast`.
- La baseline è il manifest `release-manifest-production` dell'ultima run con job produzione non saltato. Devono coincidere repository, workflow, SHA, tentativo unico riuscito, identità git, digest e stato live di entrambi i componenti. Artefatto mancante/scaduto, ultima produzione fallita, drift o letture incomplete portano a `normal`.
- L'allowlist in `scripts/deployment/release_routing_policy.json` copre `app/globals.css`, CSS sotto `app/style/`, raster/font sotto `public/` e testo `.txt`/`.md` sotto `public/content/`. Documentazione mescolata a modifiche distribuibili segue `normal`.
- I test sotto `mcp-backend/functions/tests/` e `mcp-website/tests/` restano `normal`: partecipano alle identità/pacchetti attuali. I soli test non distribuiti sotto `scripts/tests/` possono produrre `none`.
- I dispatch ordinari (`release_mode=auto`) restano `normal`, per consentire cambi di configurazione o segreti fuori git. Verify e rollback conservano i controlli precedenti.
- Il percorso rapido verifica i digest pubblici e il backend rispetto alla baseline prima dell'autenticazione cloud. Se il piano include backend o rotazione segreti si ferma prima di snapshot/deploy; ripartire con un dispatch normale. Anche snapshot e deploy riconfermano lo scope rapido.
- Primo rilascio dell'implementazione: `normal`, perché modifica workflow e codice di deployment. Non usare questa PR per cambiare il percorso della #79.

### Verifica PayPal Sandbox

Ogni deploy normale richiede il successo di `staging / paypal-sandbox` per lo SHA della run prima della promozione. Il job verifica progetto, sorgenti e digest di configurazione prima e dopo i checkout. Anche il dispatch di emergenza può saltare staging solo per modifiche statiche consentite con baseline verificata e configurazione invariata. In caso di modifiche al checkout o baseline non verificabile passa dal percorso normale.

Nell'environment GitHub `staging` configurare `PAYPAL_TEST_SERVICE_ACCOUNT` con un'identità dedicata del progetto di staging, federazione WIF limitata al workflow protetto, lettura Firestore (get/list), creazione e aggiornamento degli eventi e dei codici sconto sintetici e accesso alla sola versione del segreto sandbox `PAYPAL_CLIENT_SECRET` usata dal backend (latest). Nessun ruolo in produzione. Verificare che `PAYPAL_CLIENT_ID` corrisponda e che il merchant sandbox supporti [Expanded Checkout e carte di test](https://developer.paypal.com/sandbox-testing/card-testing/).

Il job crea due eventi sintetici con prefisso `sandbox-`, chiude ciascun evento nel blocco di pulizia e conserva lo storico in staging, incluso l'incasso sintetico nelle statistiche. Se il runner viene terminato forzatamente verificare che gli eventi siano chiusi. Un rifiuto deve liberare posto e sconto senza acquisto. Il pagamento riuscito ripetuto sullo stesso ordine deve avere una sola cattura e una sola iscrizione e un solo uso dello sconto. Se la carta richiede interazione o il provider risponde con uno stato inatteso, la promozione si ferma. La perdita della risposta tra provider e backend è simulata separatamente nella suite API con emulatore.

### Emergenza

Emergenza solo su richiesta esplicita dell'owner per quel rilascio: `workflow_dispatch`, `operation=deploy`, `release_mode=emergency` e motivazione su una riga (1–300 caratteri). Actor e triggering actor devono essere l'owner; la run fissa e registra lo SHA. Richieste non valide fermano il workflow; non diventano automaticamente rapide o normali. CI e approvazione dell'environment produzione restano obbligatorie.

```bash
gh workflow run release.yml --ref main -f operation=deploy -f release_mode=emergency -f emergency_reason='Motivazione della correzione urgente'
```

L'instradamento non attribuisce nuovi ruoli cloud e non modifica branch protection, snapshot, rollback o controlli finali. Il controllo del 01/12 ha rilevato che il deploy di staging ripristinava SSR a 256 MiB: produzione e rimasta a 512 MiB e il run 46614973125 non e stato promosso. La correzione sul ramo `fix/preserve-ssr-memory` imposta 512MiB nella sola configurazione generata, include la memoria nel digest sito e controlla le revisioni attive e il tag Hosting del canale live. Il prossimo staging deve provare accesso OIDC al canale live e memoria effettiva prima della produzione; i ruoli non vengono modificati.

## Schema del percorso normale

```
SVILUPPO
  branch ─► PR ─► CI "verify" ─► merge su main
                                      │
                                      ▼
                         push su main: "Release main"
                                      │
                                      ▼
                            CI "verify" (di nuovo)
                                      │
                                      ▼
╔═══════════════════════════ 1. STAGING ═══════════════════════════╗
║  (se ENABLE_STAGING_DEPLOY=true)                                 ║
║  a. Controllo sorgente e flag                                    ║
║  b. PLAN: cosa è cambiato? (backend / sito)                   ║
║  c. Login OIDC                                                   ║
║  d. Snapshot stato attuale (per rollback)                        ║
║  e. Deploy backend (solo se cambiato) + sito (solo se cambiato)║
║  f. Verifica: identità, segreti, health, smoke                   ║
║  g. Manifest di release                                       ║
╚══════════════════════════════════════════════════════════════════╝
                                      │
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
                 staging OK                    staging FALLITO
                       │                             │
                       ▼                             ▼
            ⏸ APPROVAZIONE UMANA          STOP: produzione non parte
              (reviewer obbligatorio)       (rollback manuale se serve)
                       │
                       ▼
╔══════════════════════ 2. PRODUZIONE ═════════════════════════════╗
║  (se ENABLE_PRODUCTION_DEPLOY=true)                              ║
║  Stessi passi a-g di staging, con provider live                  ║
╚══════════════════════════════════════════════════════════════════╝

OPERAZIONI MANUALI (mai automatiche)
  • verify   → prova OIDC in sola lettura (solo staging)
  • rollback → ripristino dallo snapshot
```

## Identità per componente

| Componente | Identità | Cambia quando |
|---|---|---|
| Backend (tutte le funzioni Python: 138 su staging dopo l'attivazione dei trigger, 141 in produzione) | impronta git di `mcp-backend/functions` + digest della configurazione pubblica del backend | cambia il codice o la configurazione del backend |
| Sito (SSR + Hosting) | impronta di `mcp-website` e `firebase.json` + digest della configurazione pubblica del sito | cambia il sito, la configurazione Hosting o le variabili pubbliche |

- Il commit **non** è scritto nelle funzioni del backend: un commit che non tocca il backend non cambia le sue funzioni.
- Il sito riporta il commit solo come provenienza (`release_sha`), non come identità.
- `deployment_health` (backend) riporta `backend_tree` e `configuration_digest`;
  `/api/deployment-health` (sito) riporta `site_tree`, `configuration_digest` e `release_sha`.
- **Passo `plan`:** confronta le identità in produzione/staging con quelle del commit. Se lo stato live non è leggibile,
  la release si ferma (nessun deploy "alla cieca"). Solo documentazione, test o tooling: non si deploya nulla.
- **Manifest:** `release-<ambiente>.json` (commit, identità, cosa è stato deployato e cosa saltato), artifact per 90 giorni.

### Profilo di staging: HTTP, trigger Firestore e SSR

Staging distribuisce 130 funzioni HTTP Python, gli 8 trigger Firestore e una SSR; i 3 scheduler presenti nel sorgente
non vengono mai distribuiti (agirebbero da soli sui dati di prova).
Lo snapshot confronta l'inventario live con la discovery SDK offline filtrata a HTTP ed `event` (138),
prima dei controlli individuali sulle revisioni. Funzioni mancanti o aggiuntive fermano il rilascio.
Il deploy backend ordinario OIDC seleziona le stesse 138, verificate con firebase-tools 14.26.0 anche contro
collisioni di prefisso. Il guard consente solo aggiornamenti delle funzioni approvate (trigger solo se approvati come
`event`) e della SSR esistente; rifiuta creazioni, cancellazioni, scheduler, job Scheduler, scritture IAM di progetto,
servizi e segreti e modifiche alla retention. Dopo ogni deploy e in `verify` `verify_trigger_invokers` controlla che
ogni trigger possa invocare il suo servizio.
Produzione conserva la discovery completa e il selettore dell'intera codebase, con i propri gate (invariata).
I trigger si creano una volta sola con lo strumento dell'owner descritto sotto; gli scheduler restano esclusi.

### Test email di staging (opzionali, spenti per impostazione predefinita)

- Rilascio da merge: partono se una PR unita dopo l'ultimo rilascio di produzione riuscito ha l'etichetta
  `test-email`, messa su richiesta dell'owner. La richiesta resta valida finche la produzione non viene rilasciata
  (quindi ogni merge successivo ripete la prova, 3 email); si annulla togliendo l'etichetta o con un lancio manuale.
- Dopo un fallimento non usare "Re-run jobs" (il secondo tentativo non e utilizzabile per il rollback): avviare una
  nuova run manuale e scegliere `email_tests`.
- Lancio manuale (`operation=deploy`): `email_tests=run` esegue la prova; `window` apre solo la finestra email.
- Il job gira dopo lo staging (anche senza nulla da rilasciare), mai in produzione. Richiesto e non riuscito: la
  produzione non viene richiesta. Spento: non blocca. Rilasci rapidi e di emergenza non lo eseguono.
- La prova invia 3 email (limite 10 al giorno), richiude la finestra ed elimina cio che ha creato; non legge la casella.
- Prima dell'uso servono identita, permessi e destinatario descritti nel piano
  `docs/superpowers/plans/2026-11-29-staging-triggers.md`.

### Attivazione dei trigger su staging (una tantum, owner)

Pipeline con trigger (PR `feat/staging-triggers-pipeline`) e trigger creati devono arrivare insieme: tra la creazione e
il merge nessun altro rilascio (la pipeline vecchia si ferma allo snapshot con 138 funzioni live, quella nuova senza
trigger). Fermarsi e sicuro, ma blocca ogni rilascio. Dettagli, permessi e analisi del rollback in
`docs/superpowers/plans/2026-11-29-staging-triggers.md`.

Da un checkout pulito del commit approvato (gia su GitHub), con `npm ci` e `.venv` propri, `gcloud` sull'account
dell'owner e un ADC personale privato senza `quota_project_id` (o con staging):

```bash
export BOOTSTRAP_OPERATOR_EMAIL=<email owner> BOOTSTRAP_APPROVED_SHA=<commit> BOOTSTRAP_OPERATOR_ADC=<percorso assoluto ADC>
.venv/bin/python scripts/deployment/activate_staging_triggers.py create --from-github-variables          # prova a secco
TRIGGERS_APPROVED=true .venv/bin/python scripts/deployment/activate_staging_triggers.py create --apply --from-github-variables
# subito dopo: merge della PR; il suo rilascio e la prima verifica ordinaria con i trigger
```

- La prova a secco non scrive nulla: stampa le funzioni da creare, i binding di progetto mancanti (confrontati col dry
  run del CLI) e gli invoker per servizio; salva il piano. `--apply` rifiuta un piano cambiato.
- Errore a meta: nessun rollback o retry automatico; esito in `.local/release/staging-triggers-result.json`.
- Rientro: `activate_staging_triggers.py remove --from-github-variables` (a secco), poi con
  `TRIGGERS_REMOVAL_APPROVED=true` e `--apply`: cancella i trigger presenti e solo i binding registrati come aggiunti;
  poi subito il revert della PR. A mano: `gcloud functions delete <id> --region us-central1 --project
  mcp-website-dev-39539 --quiet` e `gcloud projects remove-iam-policy-binding ... --condition=None`.
- Il rollback del traffico non ripristina i trigger Eventarc: e accettabile solo perche i filtri vengono dai file di
  topologia, esclusi dai rilasci automatici. Gli snapshot di prima dell'attivazione non valgono piu per il rollback manuale.
- Ri-baseline di staging: `migrate_staging.py` aggiorna sul posto anche gli 8 trigger (dal 01/12/2026, non ancora
  eseguito in questa forma); un trigger mancante o non invocabile lo ferma.

Il controllo iniziale `actAs` del CLI fissato viene indirizzato agli account dedicati
build/runtime/SSR del manifest, con verifica del progetto e risultato strettamente positivo.
Il controllo originale richiedeva sempre l'account Appspot predefinito anche con runtime
personalizzati: non si concedono permessi su quell'account inutilizzato per superarlo.
Dinieghi, risposte mancanti e errori IAM fermano il rilascio; i divieti di scrittura IAM restano attivi.

### Limiti noti (dalla revisione indipendente)

- **Segreti ruotati:** le funzioni usano una versione numerica del segreto fissata al deploy e l'identità del backend
  la ignora. Il deploy controlla le revisioni attive e, se una usa una versione più vecchia dell'ultima, aggiorna il
  backend. Se firebase-tools salta comunque le funzioni invariate lo dirà l'esperimento E1 dopo la migrazione.
- **Baseline controllata** (cambio a trigger/decorator/`function_secrets.py`/`firebase.json`): deve ridepoyare **entrambi**
  i componenti, così il commit del sito (usato come riferimento di topologia) avanza; altrimenti i rilasci successivi si
  fermano in modo sicuro ma permanente.
- **Tooling di deploy** (versione di firebase-tools, `.python-version`, workflow, `scripts/deployment`): volutamente fuori
  dall'identità, perché una modifica solo al tooling non deve deployare niente. Un upgrade di firebase-tools richiede un
  rilascio forzato dei due componenti.
- **Hosting vs SSR:** il sito è verificato solo tramite l'endpoint SSR. Dopo un rollback fallito a metà
  ("intervento dell'owner") una versione Hosting non allineata non verrebbe rilevata dal `plan`.
- **Health endpoint pubblico (debito, decisione owner 2026-11-25):** `deployment_health` è raggiungibile senza token
  (come le altre funzioni HTTP; la protezione è nei decorator). Espone solo ambiente, progetto, impronta del codice e
  digest della configurazione, nessun segreto. Da rendere privato dopo la prima release: richiede IAM dedicato su quella
  funzione, adeguamento dei guard di deploy e token per `plan` e smoke.

## Migrazione una tantum di staging

Le 130 funzioni di staging portano ancora lo SHA e non riportano `backend_tree`: il `plan` le segna come cambiate e
lo `snapshot` si rifiuta (nessuna identità precedente leggibile). Serve **un solo aggiornamento sul posto** di backend e
sito con le credenziali personali dell'operatore (eccezione documentata, decisione 4 del 25/11/2026), poi il flusso
ordinario via OIDC.

- Strumento: `scripts/deployment/migrate_staging.py` (`prepare`, `apply`) + `firebase-migrate.cjs`.
- Protezioni: solo staging; commit pulito di `origin/main` approvato; operatore con OAuth personale verificato;
  `MIGRATION_APPROVED=true` (consenso distinto da quelli del bootstrap); l'inventario cloud deve coincidere
  esattamente con le funzioni HTTP, gli 8 trigger e il sito SSR del codice (un trigger mancante la ferma).
- Può solo **aggiornare** le funzioni HTTP e i trigger Firestore esistenti: creare, cancellare e scheduler sono rifiutati
  dalle guardie; concorrenza 3. Fasi: backend, verifica di tutti gli stamp e che ogni trigger possa invocare il suo
  servizio (controllo ripetuto anche prima del primo aggiornamento), sito, verifica con smoke.
- Prima del primo aggiornamento controlla anche identità di build/runtime delle funzioni e la retention del registro
  (nessuna policy che possa cancellare immagini, salvo dry run); non può scrivere IAM dei segreti.
- Va eseguita da un checkout pulito di `origin/main` con le proprie dipendenze installate (`npm ci`), non da un
  collegamento a un altro checkout.
- Esito pubblico in `.local/release/migration-result.json`. In caso di errore si ferma: nessun rollback né retry
  automatici. Non produce una baseline di rollback (`ROLLBACK_BASELINE_VERIFIED` resta falso).
- Poi: due rilasci ordinari via OIDC, un rollback provato, e solo allora il flag baseline.

Regole: staging sempre prima; produzione solo dopo staging riuscito e approvazione di una persona;
ogni ambiente ha il proprio snapshot di rollback.

## Migrazione una tantum di produzione

Produzione gira sul deploy storico: nessuno stamp di rilascio (`/deployment_health` e `/api/deployment-health` danno 404),
quindi `plan` e `snapshot` si rifiutano. Serve **un solo aggiornamento sul posto** con le credenziali personali
dell'operatore, poi il flusso ordinario via OIDC. Stato letto il 28/11/2026: 139 funzioni Python (131 HTTP o schedulate,
8 trigger Firestore), 1 sito SSR e la funzione legacy `app` (js_codebase, non toccata); il codice ne ha 141: mancano
`deployment_health` e `recover_order_event`, da **creare**. Nessuna funzione orfana, niente da cancellare.

- Strumento: `scripts/deployment/migrate_production.py` (`prepare`, `check`, `apply`) + `firebase-migrate-production.cjs`.
- Guard (`installCliGuards`, opzione `productionMigration`): aggiorna solo le 139 funzioni approvate, tipo di trigger
  invariato; crea solo le 2 nuove (accesso pubblico solo per queste); cancellare e' vietato; i job Scheduler si sostituiscono
  solo per le 3 funzioni schedulate approvate; nessuna scrittura IAM su segreti, progetto o servizi.
- `check` (sola lettura, nessuna scrittura): inventario esatto, invoker Cloud Run coerenti (HTTP `allUsers`, schedulate
  l'account runtime), retention del registro, e salva `.local/release/pre-migration-traffic.json` (nomi di servizi e
  revisioni che servono traffico adesso, punto di partenza per un ripristino manuale).
- `apply`: richiede `PRODUCTION_MIGRATION_APPROVED=true` (consenso distinto), operatore con OAuth personale verificato,
  commit pulito di `origin/main`. Fasi: backend, verifica di tutti gli stamp, sito, smoke. In caso di errore si ferma:
  nessun rollback ne' retry automatici. Non produce una baseline di rollback.
- Le variabili pubbliche si leggono con `--from-github-variables` (solo i 13 nomi pubblici dell'Environment `production`).
- Prerequisito di provisioning (scritture cloud a parte, con ok dell'owner): le 3 funzioni schedulate devono avere come
  unico invoker l'account runtime; `check` elenca quelle da correggere.
- **Eccezione accettata dall'owner il 28/11/2026:** per lanciare in giornata la revisione indipendente del codice di
  guardia e gli strumenti di ripristino dedicati sono rimandati a dopo la migrazione.

## Prova live di produzione (28/11/2026): cosa e emerso

Un acquisto reale da 0,30 EUR su un evento temporaneo ha provato la catena completa dopo la migrazione. Ha trovato quattro
problemi che nessun controllo precedente poteva vedere (i controlli pubblici non pagano e non vedono i trigger):

| Problema | Causa | Correzione e regola |
|---|---|---|
| Ordine PayPal con 500 | `PAYPAL_CLIENT_SECRET` in Secret Manager era il segreto **sandbox** con un a-capo finale | Nuova versione con il segreto live. Dopo aver creato un segreto, verificarlo con una chiamata di sola lettura al provider (PayPal: token OAuth, MailerSend: `GET /domains`) prima del primo rilascio; mai a-capo finali; confrontare con il valore legacy per hash senza stamparlo |
| Email non spedibili | `MAILERSEND_API_KEY` conteneva un valore sbagliato (987 caratteri) | Nuova versione con la chiave valida |
| Pass2U | `PASS2U_API_KEY` con a-capo finale (l'header HTTP viene rifiutato) | Nuova versione senza a-capo |
| Nessun ticket, 403 sui trigger | I servizi dei trigger evento non avevano `roles/run.invoker` per `app-runtime` (account dei trigger Eventarc) | Binding sui servizi evento. Controllo automatico `verify_trigger_invokers` (release.py): ogni funzione a evento deve poter essere invocata dall'account del suo trigger. Gira dopo ogni deploy, nell'operazione `verify` e nello strumento di migrazione (prima e dopo) |

- I segreti sono fissati a una versione: dopo una nuova versione serve aggiornare i soli servizi collegati (oggi a mano con
  `gcloud run services replace` cambiando il numero di versione; la pipeline invece ridistribuirebbe tutto il backend).
- Memoria: a 256 MiB il runtime superava il limite su `get-event-by-id`, `get-published-radio-episodes`,
  `on-participant-created` e `process-analytics-rebuild-job` (resta `running` a 0%: probabile causa delle statistiche ferme
  da luglio). Ora 512 MiB globale (massimo compatibile con CPU frazionaria).
- Un conto PayPal business non puo pagare se stesso: provare con un conto personale diverso.
- Chiudere la finestra PayPal non rilascia il posto: la prenotazione dura 10 minuti e blocca un nuovo checkout della stessa
  persona (409 "Partecipante gia incluso in un checkout in corso"). Il frontend non ha `onCancel`/`onError`.
- Cancellare un evento dall'admin elimina solo il documento evento; con acquisti collegati lascerebbe orfani partecipanti,
  acquisti, ordini e prenotazioni. La pulizia del test usa `scripts/operations/live_checkout_test/`.

**Procedura di prova live** (da ripetere prima di ogni lancio importante): `create_test_event.py` crea un evento pubblico da
0,30 EUR con un solo posto (finestra massima 20 minuti, titolo "TEST - do not buy"); si paga con un conto personale; si
controllano log, ordine, acquisto, partecipante, email e trigger; `cleanup_test_event.py` (dry run di default) salva un backup e
cancella solo i documenti elencati (`--apply --confirm-id`); infine rimborso a mano dal pannello PayPal.
### Prova B del 30/11/2026 — checkout soci dopo il rilascio

- Rilascio `46441097157` riuscito; 13/13 controlli pubblici, 142 funzioni ACTIVE, SSR 512 MiB, tre Scheduler abilitati. Nessun errore/5xx o rifiuto 401/403/429 dei trigger nelle finestre log controllate.
- Evento temporaneo `ONLY_MEMBERS`, un posto, prezzo aggiornato a 0,20 EUR su richiesta owner. Ordine e cattura PayPal COMPLETED, totale reale **0,20 EUR**: la tessera e inclusa nel prezzo, non si sommano 10 EUR al checkout.
- Verificati acquisto, partecipante, tessera 2026, ID/URL Wallet e UID Auth collegato; due email ricevute nella casella di prova, logo corretto, biglietto PDF allegato (54.258 byte). Lettura diretta Firebase Auth negata dai permessi dell'operatore: esistenza corrente da controllare dall'owner.
- **Difetto rilevato, correzione preparata nella PR #79 (non ancora distribuita):** consenso promozionale deselezionato e `participants.newsletterConsent=false`, ma nuova tessera con `newsletter_consent=true`. `create_memberships_for_targets` non passa il consenso a `Membership`, che mantiene il default true. Regressione aggiunta su richiesta owner nel commit locale `7e0e50f` (`test/checkout-newsletter-consent`): consenso accettato, rifiutato e omesso. Verifica collegata: 101 PASS, 2 FAIL attesi sui casi rifiutato/omesso. Correzione locale successiva: il nuovo socio riceve il consenso del checkout. Prima del fix: 101 PASS e 2 FAIL; dopo: 103 PASS e suite unit completa 1487 PASS (warning HarfBuzz preesistente). Blocco finale PR #79: consenso, location con deadline/retry SDK corretti, PDF soci e rimozione helper chiavi. Review indipendente approvata senza rilievi residui, 1495 unit PASS sul candidato completo; CI verde e merge `fd2fd33d`; Release main `46483942467` avviato sul percorso normale, senza approvazione produzione. PR #74 separata, corretta e approvata tecnicamente ma ancora soggetta ai prerequisiti di attivazione staging.
- Pulizia: prova a secco e cancellazione dei soli sette documenti dell'evento; attesa dei trigger di cancellazione e rimozione dei due job analytics completati e dello snapshot `exists=false` da essi rigenerato. Backup privato con indirizzi mascherati. PDF di prova eliminato dallo Storage; copia allegata conservata nella casella di prova. Nessuna modifica applicativa, merge o deploy.
- Residui owner: eliminare il socio fittizio Mario Prova dall'admin (invalidazione Wallet), verificare/eliminare il relativo account Firebase Auth, rimborsare 0,20 EUR da PayPal. Questi tre passi non risultano eseguiti.

## Ri-baseline controllato (file di topologia)

`verify_topology` rifiuta ogni rilascio automatico se, tra il commit del sito live e il nuovo commit, cambiano
`firebase.json`, `mcp-backend/functions/triggers`, `mcp-backend/functions/api/decorators` o
`mcp-backend/functions/config/function_secrets.py` (opzioni globali: account, limiti di istanza, memoria). Il controllo e nello
snapshot, quindi **blocca ogni rilascio** finche il commit live non include la modifica. Esempio: la PR #57 (512 MiB) ha fatto
fallire il rilascio staging `46191545324` allo snapshot, prima di qualsiasi modifica (errore "trigger/deployment topology changed").

Secondo caso, il 30/11/2026: la memoria del sito a 512 MiB (`firebase.json`) ha fermato il rilascio `46402366467` allo
snapshot, senza modifiche. La riga e stata ritirata: rientra nel prossimo ri-baseline, insieme alle altre di topologia.

**Eccezione (owner, 19/12/2026):** se i soli file cambiati tra quelli sopra sono in `mcp-backend/functions/triggers`,
la pipeline rilascia lo stesso, **senza rollback**: se il deploy fallisce, o se si lancia il rollback a mano, il
ripristino viene rifiutato e serve un intervento manuale. Un cambio di evento o percorso ascoltato da un trigger va
controllato a mano dopo il rilascio.

Procedura: un aggiornamento sul posto con le credenziali dell'operatore, che ristampa l'identita di ogni funzione al nuovo commit.
- Staging: `scripts/deployment/migrate_staging.py prepare|apply` (funzioni HTTP, 8 trigger e sito,
  `MIGRATION_APPROVED=true`). Esteso ai trigger il 01/12/2026, non ancora eseguito in questa forma.
- Produzione: `scripts/deployment/migrate_production.py check|apply --update-only` (tutte le funzioni esistono: nessuna creazione),
  stessi controlli e consensi della migrazione, `PRODUCTION_MIGRATION_APPROVED=true`. Prima `check` (sola lettura).
- Regola: raggruppare le modifiche di topologia in un solo ri-baseline per ambiente.
- Credenziali: gli strumenti accettano un ADC senza `quota_project_id` o con quello dell'ambiente di destinazione. Con l'ADC
  puntato su produzione, per staging serve una copia privata temporanea senza quel campo (cancellata subito dopo).
- Il checkout non deve avere file `.env*` generati da un run precedente (backend e sito): rimuoverli prima di rilanciare.
- Eseguire `apply` **scollegato dal terminale** (nuova sessione di processo, `caffeinate -i`): dura circa 40 minuti.
  Il 28/11/2026 il primo ri-baseline di produzione e stato ucciso dalla chiusura della sessione dopo il backend, prima del
  sito; il file di esito e rimasto `started` perche la terminazione non e un'eccezione Python (SIGTERM/SIGHUP non gestiti).
  Rilanciato con lo stesso comando il 29/11 (00:50-01:28 UTC): esito `migrated-not-a-rollback-baseline`.

## Rollback

**Snapshot (prima di ogni deploy, passo d).** Salva, per ogni servizio Cloud Run, le revisioni attive e le
percentuali di traffico; la versione di Hosting; le versioni dei segreti usate; l'elenco delle funzioni;
SHA e digest. Resta come artifact `rollback-<ambiente>` per 30 giorni.

**Rollback (avvio manuale con l'ID della run dello snapshot).**
1. Controlla che la run sia una release fidata di `main` di questo repository.
2. Controlla **tutti** i bersagli prima di cambiare qualcosa: servizi, funzioni, versioni dei segreti ancora attive.
3. Riporta il traffico Cloud Run alle revisioni salvate e Hosting alla versione salvata.
4. Verifica che il traffico coincida con lo snapshot ed esegue lo smoke sull'identità precedente.

**Limiti**
- I dati dell'applicazione non vengono ripristinati.
- Non ripristina filtri Eventarc, definizioni Scheduler, regole e indici Firestore: se cambiano, il rilascio
  automatico si rifiuta (serve una baseline controllata).

**Stato della prova: NON ancora provato su un ambiente reale.** Esistono solo test con simulazioni.
`ROLLBACK_BASELINE_VERIFIED=false` significa esattamente questo; diventa vero solo dopo un rollback reale su staging.

### Prima prova reale su staging

Per evitare il requisito circolare di una baseline già provata prima del primo rollback,
il consenso temporaneo `STAGING_RELEASE_PROOF_APPROVED=true` nell'Environment `staging`
consente le prove **solo con avvio manuale** (`workflow_dispatch`) e solo su staging.
Non certifica la baseline, non sostituisce `PAYMENT_ROLLOUT_APPROVED` e non disabilita
reviewer, vincolo `main`, CI, WIF, inventario, snapshot, controlli dei segreti o smoke.
Produzione richiede sempre `ROLLBACK_BASELINE_VERIFIED=true` nel proprio Environment.
Il consenso temporaneo e `ENABLE_STAGING_DEPLOY` richiedono autorizzazione dell'owner;
`ENABLE_PRODUCTION_DEPLOY` resta disabilitato durante queste prove.

Sequenza del blocco approvato il 26/11/2026:
Il dataset ridotto è già caricato: il loader entra nella PR come strumento della precedente
importazione una tantum, senza rieseguirlo durante queste prove. Non controlla la topologia cloud:
un futuro riuso richiede nuova verifica dell'assenza di trigger/scheduler e nuova approvazione;
i flag di consegna disabilitati nei dati non escludono ogni effetto dei trigger.

1. Merge del loader sintetico, correzione del gate e commento nel sorgente sito:
   il backend deve avere la stessa identità della migrazione, il sito deve cambiare.
2. Con CI verde e consenso dell'owner, avvio manuale `deploy` nell'Environment `staging` vincolato a `main`:
   piano solo sito, snapshot conservato, manifest con backend escluso, smoke riuscito.
3. Secondo merge con sola modifica minima al backend, poi rilascio manuale:
   piano solo backend, sito escluso, snapshot e smoke riusciti; raccogliere evidenze E3.
4. Avvio manuale `rollback`, ambiente `staging`, ID della run del secondo rilascio:
   ripristinare lo stato precedente al secondo rilascio e verificare traffico, Hosting e identità.
5. Solo dopo esito verificato, owner imposta la baseline a `true` e rimuove il consenso temporaneo.

I due merge sono necessari per avere due stati successivi di `main` con componenti differenti.
E1/E2 richiedono una prova dedicata approvata: un rilascio senza cambi viene escluso dal
`plan` e non esercita il salto delle funzioni invariate dentro firebase-tools.

**Tentativo iniziale del 26/11/2026:** PR #28 unita in `134bb5c`; run `45780635762`
con CI riuscita e piano solo sito. Snapshot fermato dal confronto errato fra le 141 funzioni
del sorgente e le 130 HTTP previste su staging. Upload snapshot, deploy e produzione saltati;
health live ancora sulla migrazione `817af53`. Rimossi entrambi i flag temporanei
(`ENABLE_STAGING_DEPLOY`, `STAGING_RELEASE_PROOF_APPROVED`); baseline ancora falsa.
La correzione del profilo deve superare test, review e CI prima del nuovo tentativo.

### Troubleshooting del secondo tentativo

PR #29 unita in `a9f5d14`; run `45829126698` del 26/11/2026:
- CI riuscita e piano solo Hosting; snapshot riuscito e artifact `rollback-staging` conservato.
- Comando Hosting fallito; rollback automatico segnalato incompleto. Nessuna nuova build cloud osservata.
- Lettura indipendente successiva: 131 funzioni ACTIVE; traffico di tutti i 131 servizi, versione Hosting
  e identità di sito/backend coincidono con lo snapshot `817af53`. Questo non certifica il rollback.
- Flag temporanei rimossi, baseline falsa; nessun retry o ampliamento IAM autorizzato dal solo errore.

La causa storica dei due fallimenti resta **non identificata**: il wrapper scartava codice di uscita,
stdout/stderr, e il gestore annidato nascondeva anche il motivo del rollback. Gli audit filtrati non
hanno restituito errori utilizzabili. Snapshot/topologia e sintassi `gcloud` verificati offline;
i grant IAM statici necessari risultano presenti, ma non provano l'esito di una scrittura.
La sorgente [dell'azione auth fissata](https://github.com/google-github-actions/auth/blob/7c6bc770dae815cd3e89ee6cdf493a5fab2cc093/src/client/workload_identity_federation.ts#L175-L214)
usa un URL per ottenere il subject token: la sola durata del job non dimostra credenziali scadute.

Le diagnostiche conservano operazione approvata, exit code, durata, fase, categoria e stato SDK
numerico; non stampano argomenti, stdout/stderr grezzi, messaggi SDK, URL autenticati o credenziali.
Errori deploy e rollback restano distinti. Il gestore viene collegato anche all'`errorOut` reale
di firebase-tools 14.26.0, che intercetta internamente gli errori asincroni prima del catch esterno.
Lo stato SDK 500 può essere un default del CLI, non una risposta HTTP osservata.

**Prossima prova:** dopo CI e merge della diagnostica, avvio manuale `operation=verify` su `main`,
senza abilitare flag di deploy. Usa la stessa WIF e il CLI fissato per autenticazione, lettura del sito
Hosting, `testIamPermissions` sul progetto e `actAs` sui tre account dedicati. Non esegue build,
deploy, aggiornamenti del traffico, pubblicazioni Hosting o accessi ai valori dei segreti.
Un esito positivo restringe l'indagine, ma non dimostra ancora che deploy o rollback funzionino.

**Sonda eseguita:** PR #30 unita in `9a86753`; run `45872874707` riuscita.
Autenticazione Firebase sotto WIF, lettura Hosting, permessi progetto e `actAs` sui tre account
dedicati verificati, 131 funzioni elencate; staging/deploy, rollback e produzione saltati.
Anche la build locale release con configurazione pubblica staging e senza credenziali cloud
è riuscita. La sonda conferma l'autenticazione e i permessi controllati; non copriva ancora
`apikeys.keys.getKeyString`, aggiunto dopo l'evidenza descritta sotto.
Il controllo Appspot errato è un difetto distinto del percorso backend esplicito,
riprodotto offline con il vero hook del CLI; non spiega il precedente errore Hosting.

### Evidenza strumentata e riparazione Hosting

Run `45875197319` su `9a86753`: CI e snapshot riusciti; deploy `firebase.hosting`
fallito con stato SDK 403. Il rollback ha completato tutti i 131 aggiornamenti traffico,
poi la pubblicazione Hosting ha restituito HTTP 400. Il confronto indipendente successivo
conferma traffico e versione Hosting uguali allo snapshot; flag temporanei rimossi, baseline falsa.

Il CLI fissato evita la pubblicazione quando la versione è già attiva; il nostro rollback
ora effettua lo stesso confronto e verifica comunque la versione finale prima dello smoke.
Un sito disabilitato richiede la pubblicazione; un errore POST 400 non viene mai trattato come successo.
La duplicazione della versione è la spiegazione più supportata del precedente 400, non una lettura
del suo corpo d'errore ormai perduto: [issue primaria Firebase #10730](https://github.com/firebase/firebase-tools/issues/10730).

Per il 403, la [documentazione IAM Firebase](https://firebase.google.com/docs/projects/iam/roles-predefined-product#hosting)
richiede `roles/serviceusage.apiKeysViewer` oltre a Hosting Admin per il CLI. Nei grant di progetto
del deployer tale ruolo e il permesso `apikeys.keys.getKeyString` risultano assenti.
La sonda estesa verifica quel permesso sotto WIF prima di leggere le configurazioni SDK web/admin,
senza stampare i relativi valori. Questo distingue un requisito IAM mancante da un errore di build.
Un eventuale grant al solo deployer nel solo progetto staging richiede il consenso dell'owner:
non si aggiungono automaticamente ruoli o chiavi per far passare la prova.

La PR di riparazione include questi controlli e il precheck account dedicati prima del primo
site-only riuscito. Le modifiche ai test sito cambiano intenzionalmente `site_tree`; il sorgente
backend resta invariato. Dopo CI, merge e sonda estesa si rivaluta il rilascio site-only.

### Requisiti emersi dalle prove site-only (27/11/2026)

Letti dal diagnostico `api_target` (#33/#34), dalle etichette dello smoke (#35) e da dati Cloud Run/Hosting in sola lettura:

- Il deploy Hosting con web frameworks legge l'API Firebase Extensions: al deployer di staging è assegnato il ruolo custom
  `stagingReleaseExtensionsList` (solo `firebaseextensions.instances.list`; policy confrontata: 1 aggiunta, 0 rimozioni;
  il ruolo predefinito `firebaseextensions.viewer` non contiene il permesso).
- Controlla anche la fatturazione: `cloudbilling.googleapis.com` doveva essere abilitata sul progetto (abilitata dall'owner).
- Dopo un rollback la release Hosting più recente ha tipo `ROLLBACK`: lo snapshot accetta `DEPLOY` e `ROLLBACK`
  (`SITE_DISABLE` resta rifiutato).
- Ogni ripristino aggancia il traffico a una revisione precisa; da quel momento le revisioni create dai deploy non ricevono
  traffico e il sito pubblico serve ancora il commit precedente (smoke: `site release commit`). Hosting, alla release,
  aggancia la nuova versione alla "ultima revisione pronta" del servizio: con il traffico agganciato la nuova revisione
  non avanza e la versione riusa il tag di quella vecchia (verificato: la versione `c17f967b` puntava a `fh-f21a9371…`).
  `serve_latest_revisions` riporta quindi a `--to-latest` i servizi del componente **prima** del suo deploy e li ricontrolla dopo.
  Limite noto: prima del deploy il traffico passa all'ultima revisione esistente, che dopo un tentativo fallito può essere
  la revisione del tentativo fallito. Su staging è accettabile; prima di produzione il rollback dovrebbe eliminare le
  revisioni create dal deploy fallito (il deployer ha `run.revisions.delete`).

### Primo rilascio ordinario riuscito su staging (27/11/2026)

Run `46048768103` (site-only, `workflow_dispatch`, OIDC): `plan` = solo `hosting`; snapshot, deploy del sito,
`serve_latest_revisions` prima e dopo, verifica di identità e smoke riusciti; manifest `release-manifest-staging`
pubblicato. Il backend è rimasto intatto (`backend_tree` invariato), il sito riporta il commit del run e il nuovo
`site_tree`. Prova successiva: backend-only (una parola nella docstring di `deployment_api.py`, comportamento invariato).

## Flusso veloce (28/11/2026)

Obiettivo: dal merge su `main` a staging in automatico, senza ripetere lavoro già provato.

- **CI una sola volta.** `release.yml` ha un job `evidence` (solo lettura dei metadati GitHub, nessuna identità cloud) che
  riusa la CI della PR **solo se** il commit su `main` è il merge di una sola PR, l'albero del commit coincide con quello della
  testa della PR (ramo aggiornato) e `Core WS1 checks` è passato su quella testa; per un dispatch manuale, se un push run dello
  stesso commit ha superato `gate`. Nel dubbio rigira la suite completa. Ogni job di rilascio dipende da `gate`
  (suite passata ora, oppure riusata con prova).
- **Scenari API solo se serve.** Nelle PR che non toccano backend, strumenti di staging, regole Firestore/Storage o
  configurazione Firebase si saltano gli scenari API sintetici (~3,5 min); gli altri eventi li eseguono sempre.
- **Dry run prima dello snapshot.** Il deploy esegue `release.py check`: se il backend sarà rilasciato, lancia la fase di
  validazione del CLI (`--dry-run`) prima di catturare lo snapshot; un errore di permessi emerge in pochi minuti senza
  snapshot, scritture né ripristino. `operation=verify` esegue lo stesso controllo in sola lettura.
- **Permessi di produzione.** Il dry run del CLI non verifica tutti i permessi del deploy reale: in produzione `check`
  esegue prima la probe dei permessi, inclusi `cloudscheduler.jobs.get` e `cloudscheduler.jobs.update`. Il 29/11/2026
  il primo deploy backend via pipeline (run 46264225146) ha aggiornato le 141 funzioni ed è stato rifiutato sui 3 job
  Scheduler; il ripristino automatico ha riportato la produzione alla versione precedente. Da allora `github-deploy`
  ha in produzione il ruolo `productionReleaseScheduler` (solo quei due permessi).
- **Staging automatico.** Con la baseline `ROLLBACK_BASELINE_VERIFIED=true` sull'Environment staging non serve più il consenso
  `STAGING_RELEASE_PROOF_APPROVED`. L'interruttore è `ENABLE_STAGING_DEPLOY`: acceso, ogni push su `main` rilascia solo i
  componenti cambiati; spento, i rilasci si fermano (interruttore di emergenza).

- **Snapshot per componente.** `check` decide una sola volta quali componenti cambiano (identità live + segreti ruotati) e
  scrive `.local/release/scope.json`. `snapshot` cattura servizi e segreti **solo** dei componenti in scope (schema 3, campo
  `scope`); la versione Hosting si registra sempre. `deploy` rilascia esattamente lo scope dello snapshot e si ferma se lo stato
  live richiede un componente fuori scope (nessun baseline parziale). `rollback` valida e ripristina solo i servizi in scope;
  uno snapshot schema 2 resta valido e copre entrambi i componenti. Rilascio senza modifiche: scope vuoto, nessun servizio.
  Un rilascio solo sito non esegue più le ~130 verifiche delle revisioni backend nello snapshot né la scansione segreti due volte.

- **Controlli dopo il rilascio.** Dopo deploy e smoke, `scripts/staging/post_deploy_checks.py` esegue solo GET pubblici in sola
  lettura (nessuna credenziale, nessuna scrittura): guardie di autenticazione (admin/member senza token e con token non valido
  → 401/403), contratto delle API pubbliche (JSON, errori 4xx senza stack trace) e pagine del sito (home, eventi, radio,
  contatti, robots). Un fallimento rende rosso il job ma **non** avvia un ripristino automatico: decide l'owner.
  `test_endpoint_authentication_inventory.py` (statico) fallisce se un endpoint nasce senza guardia o se la superficie pubblica
  cambia senza aggiornare l'elenco rivisto.

### Baseline di rollback su staging (decisione owner 28/11/2026)

`ROLLBACK_BASELINE_VERIFIED=true` su staging dopo: rilascio sito (run `46048768103`) e rilascio backend + sito
(run `46075562302`) via OIDC riusciti, e 8 ripristini automatici verificati. **Rischio accettato dall'owner:** il percorso
manuale `operation=rollback` con `snapshot_run_id` non è mai stato eseguito; lo stesso `rollback()` è però esercitato dal
ripristino automatico. Produzione richiede la propria baseline.

## Produzione: stato e prerequisiti (verifica di sola lettura del 28/11/2026)

**Stato rilevato.** La produzione (`mcp-website-2a1ad`) gira ancora con il deploy storico: nessun Environment GitHub
`production`, nessun pool WIF, nessun account di servizio dedicato (solo quelli di default), nessuna variabile di rilascio.
Le credenziali dei provider (PayPal live, MailerSend, Pass2U, SoundCloud, ecc.) sono **variabili d'ambiente in chiaro nelle
revisioni Cloud Run**; in Secret Manager esiste solo `GENDER_API_KEY`. Il codice nuovo vuole `PAYPAL_MODE` (rifiuta
`PAYPAL_ENV`, che oggi vale `production`) e i segreti in Secret Manager con accesso per-segreto all'account runtime.

**Perché non prima del lancio.** Il primo rilascio OIDC cambia la configurazione runtime (modalità provider, segreti,
account, CPU) di tutti gli endpoint, incluso il pagamento PayPal live, e richiede il click del revisore. Dopo il lancio.

**Ordine proposto (ogni passo cloud richiede l'ok dell'owner; i valori dei segreti non passano dalla chat):**
1. Segreti: creare in Secret Manager `PAYPAL_CLIENT_SECRET` (live), `MAILERSEND_API_KEY`, `PASS2U_API_KEY`,
   `SOUNDCLOUD_CLIENT_SECRET` (+ `GENDER_API_KEY` già presente), con le versioni attuali; il copia-incolla lo fa l'owner.
2. Identità: account di servizio build/runtime/web-runtime/deployer, pool e provider WIF limitati a repository, ramo `main`
   ed Environment `production`; stessi permessi minimi di staging (ruolo per elencare le estensioni, lettura metadati
   Firestore, API Cloud Billing, `apiKeysViewer`, accesso per-segreto al solo account runtime).
3. GitHub: Environment `production` con revisore obbligatorio (owner), senza bypass admin, solo `main`; variabili
   `WIF_PROVIDER`, `DEPLOY_SERVICE_ACCOUNT`, account runtime, ID pubblici (PayPal client id live, ecc.).
4. Prova a vuoto: `operation=verify` su produzione (sola lettura, include il dry run del backend), poi `ROLLBACK_BASELINE_VERIFIED`
   per produzione e un primo rilascio con approvazione manuale; `ENABLE_PRODUCTION_DEPLOY` resta spento finché la prova non è verde.
5. Dopo il primo rilascio: stesse verifiche di staging (smoke, controlli pubblici) e solo allora rilascio automatico dopo staging.

**Avanzamento (28/11/2026, sera).** Passi 1-3 fatti: segreti in Secret Manager, identita e WIF, Environment GitHub `production`
(revisore owner, nessun bypass admin, solo `main`, 11 variabili pubbliche). Il passo 4 `operation=verify` con
`verify_environment=production` e verde (run 46163021593): accesso federato, probe in sola lettura e dry run del backend.
A quella data erano spenti `ENABLE_PRODUCTION_DEPLOY`, `ROLLBACK_BASELINE_VERIFIED`, `PAYMENT_ROLLOUT_APPROVED`
(stato superato: vedi sotto).

### Pipeline di produzione attiva (29/11/2026)

- Dopo il ri-baseline: 141 funzioni Python `ACTIVE` a 512 MiB, sito sul commit `7641c96`, 8 trigger invocabili,
  13 controlli pubblici verdi, nessun log `ERROR` dalle 00:50 UTC, `plan` senza modifiche, controllo di topologia ok.
- `operation=verify` su produzione verde (run `46211979296`, commit `60cdf97`). L'approvazione del job e stata data da
  Claude Code con le credenziali dell'owner, su istruzione esplicita, solo per questa verifica in sola lettura.
- Attivati su conferma dell'owner: `PAYMENT_ROLLOUT_APPROVED` e `ROLLBACK_BASELINE_VERIFIED` (Environment `production`),
  `ENABLE_PRODUCTION_DEPLOY` (repository). Reviewer obbligatorio, solo `main` e nessun bypass admin restano invariati.
- **Rischio accettato dall'owner:** in produzione il rollback non e mai stato eseguito, ne manuale ne automatico.
  `ROLLBACK_BASELINE_VERIFIED=true` qui registra l'accettazione del rischio, non una prova.
- **Non ancora provato:** nessun deploy di produzione e passato dalla pipeline OIDC. Il primo va approvato e seguito di persona.
- Un job di produzione in attesa di approvazione tiene la coda `release-main`: anche lo staging successivo aspetta.
- **Approvazione solo se serve** (`production-gate`, `scripts/deployment/production_gate.py`): dopo staging un job senza
  Environment confronta gli alberi di backend e sito con quelli dichiarati dalla produzione. La produzione viene saltata
  solo se sono identici, l'ultimo job di produzione eseguito e riuscito e da allora `release.py` e
  `deploy-environment.yml` non sono cambiati. In ogni altro caso, anche se il controllo fallisce, chiede il click.
  **Non vede variabili di produzione ne versioni dei segreti:** dopo averli cambiati, avviare a mano il workflow con
  `operation=deploy`, che chiede sempre la produzione.
- Spegnere la produzione automatica: `gh variable set ENABLE_PRODUCTION_DEPLOY --body false`.
- Funzione legacy `app` (js_codebase): primo server del sito (Express + Next.js, codice rimosso il 04/05/2026). In
  produzione restava la voce senza servizio Cloud Run (indirizzo 404), non usata da Hosting, senza richieste nei log degli
  ultimi 30 giorni. 19/03/2026 e la data dell'ultimo aggiornamento della voce, non quella in cui il servizio e sparito.
  Eliminazione approvata dall'owner il 29/11/2026, da eseguire dopo che `migrate_production.py` ne accetta l'assenza.

**Cosa serve oltre ai permessi di progetto (scoperto con i fallimenti del verify, utile per ogni nuovo progetto).**
- Sul bucket Storage dell'app: `github-deploy` con un ruolo custom che contiene solo `storage.buckets.get`; `app-runtime` con `storage.objectAdmin`.
- Sui bucket `gcf-v2-sources-*` e `gcf-v2-uploads-*` della regione: `functions-build` con `storage.objectViewer`.
- Sul repository Artifact Registry `gcf-artifacts`: `github-deploy` reader, `functions-build` writer.
- A livello progetto: `roles/eventarc.eventReceiver` per `app-runtime` (richiesto dal guard se il backend ha trigger a evento),
  piu `roles/eventarc.serviceAgent` e `roles/pubsub.serviceAgent` ai rispettivi agenti; su staging li assegna, solo se
  mancano, lo strumento di attivazione dei trigger.
- Catalogo: il bucket di produzione e `mcp-website-2a1ad.firebasestorage.app` e le origini includono `https://musiconnectingpeople.com`.
- Il log del job nasconde il messaggio del guard: per capire un errore leggere `scripts/deployment/cli-guards.cjs` e confrontare con lo staging.

**Prima del primo deploy reale (non ancora fatto).** Il primo rilascio OIDC sostituisce la configurazione di tutte le funzioni
(modalita provider, segreti, account). Variabili presenti oggi nelle revisioni e non lette dal nuovo codice:
`MAILERLITE_API_KEY`, `PAYPAL_MERCHANT_ID`, `GOOGLE_MAIL_REFRESH_TOKEN`; da confrontare con i default del nuovo codice:
`GMAIL_MAIL`, `CONTACT_MESSAGES_TO_EMAIL`, `LOGO_URL`, `INSTAGRAM_URL`, `MAILERSEND_LOGO_URL`, `GENDER_API_URL`.
Decisione owner: primo deploy dopo il lancio, con approvazione manuale e snapshot di partenza.

**Latenza (misure del 28/11/2026, curl dall'Italia, 4 richieste per endpoint).** A caldo 0,22-0,33 s su produzione e staging
(baseline del 24/10: 0,26-0,39 s): invariata. Alla prima richiesta dopo inattività 4,6-13 s su entrambe (istanze a 0). Rimedio
da decidere con l'owner prima del lancio: almeno una istanza minima sugli endpoint pubblici di lettura e sul checkout (costo
mensile), oppure un ping periodico; l'import iniziale del backend è la causa da ridurre in seguito.
