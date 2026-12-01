# Staging completo di trigger Firestore

Stato al 01/12/2026: passi 1-3 completati (8 trigger attivi, PR #74). Prova manuale delle 3 email riuscita (6 trigger su 8
esercitati, dati di prova eliminati). Interruttore e job `email-tests` implementati nel codice, **non attivi**: mancano
identita dedicata, destinatario di prova ed etichetta (sotto), soggetti ad approvazione dell'owner.

## Obiettivo

Provare su staging i flussi che oggi si vedono solo in produzione: email di partecipazione, tessera, invio del luogo.

## Perimetro

- Dentro gli 8 trigger Firestore: `on_participant_created`, `on_membership_created`, `process_send_location_job`,
  `process_analytics_rebuild_job`, `on_purchase_written`, `on_participant_written`, `on_entrance_scan_written`,
  `on_membership_written`.
- Fuori i 3 lavori a orario (`rebuild_analytics_nightly`, `cleanup_stale_data`, `invalidate_memberships_new_year`):
  agirebbero da soli sui dati di prova.
- Fuori ogni modifica di comportamento in produzione.

## Stato verificato (sola lettura, 29/11, configurazione di `send-ticket` su staging)

| Voce | Valore |
|---|---|
| Email | `staging`, solo destinatari in `MAIL_ALLOWED_RECIPIENTS`; gli altri sono rifiutati |
| Wallet Pass2U | `fake` (il codice rifiuta valori reali su staging) |
| Newsletter Sender | `disabled` |
| Genere | `fake` |
| PayPal | `sandbox` |
| Segreti usati dai trigger | `MAILERSEND_API_KEY` presente |
| API | Eventarc, Pub/Sub, Scheduler, Run abilitate |
| Trigger Eventarc esistenti | nessuno |
| Firestore / funzioni | `nam5` / `us-central1` |

Effetto reale che resta: `on_membership_created` crea un account Firebase Auth nel progetto di staging.

## Passi

1. **Codice, una PR da non unire subito.** Su staging l'inventario atteso e i selettori di deploy includono le funzioni
   `event` (oggi solo `http`: `scripts/deployment/release.py`, `firebase.cjs`, `cli-guards.cjs`). La pipeline continua a
   rifiutare creazioni e cancellazioni; i job a orario restano esclusi. Test dei guardrail, produzione invariata.
2. **Strumento di creazione, nella stessa PR.** Comando dell'owner con prova a secco: crea solo gli 8 trigger e
   assegna solo i permessi mirati (ricezione eventi all'account runtime, invocazione sui singoli 8 servizi). Rifiuta i
   permessi a livello di progetto proposti da Firebase CLI per account predefiniti. L'elenco esatto dei permessi si
   fissa con la prova a secco, prima di applicare.
3. **Attivazione (richiede approvazione).** Dal commit della PR, con CI verde: creazione degli 8 trigger, controllo
   degli account invocanti (`verify_trigger_invokers`), poi merge immediato. Tra creazione e merge nessun altro rilascio:
   la pipeline attuale si ferma se trova funzioni in più, quella nuova se ne mancano.
4. **Prova email.** Script che crea un socio e un partecipante di prova con un indirizzo autorizzato, avvia un invio del
   luogo, controlla esiti e log, poi elimina solo cio che ha creato (documenti e account Auth). Gira nella pipeline,
   solo se acceso dall'interruttore descritto sotto.

## Passi 1-2: cosa e stato implementato (30/11/2026)

- **Pipeline** (`release.py`, `firebase.cjs`, `cli-guards.cjs`): su staging inventario atteso, selettori e guard
  comprendono HTTP ed `event` (138 funzioni), mai gli `schedule`. Il guard ordinario aggiorna solo le funzioni approvate,
  rifiuta creazioni, cancellazioni, job Scheduler, scritture IAM di progetto, servizi e segreti. `verify_trigger_invokers`
  gira gia dopo ogni deploy e in `verify` anche su staging: dopo l'attivazione controlla 8 trigger. Produzione invariata
  (stessa discovery completa, selettore dell'intera codebase, nessuna opzione di guard), provato dai test.
- **Strumento** `scripts/deployment/activate_staging_triggers.py` + `firebase-triggers.cjs`, prova a secco per default.
  `create`: controlli in sola lettura (inventario esatto 130 HTTP + 1 SSR e nessun trigger Eventarc, retention del
  registro, identita backend live uguale al commit, topologia, stamp di tutte le revisioni), dry run del CLI col guard
  `createTriggers` che elenca i binding mancanti; i due elenchi devono coincidere. Salva il piano. `create --apply`
  (`TRIGGERS_APPROVED=true`, piano invariato): binding di progetto mancanti, attesa 120 s, creazione dei soli 8 trigger,
  invoker sui loro 8 servizi, verifica (inventario 138 + SSR, identita, stamp, account del trigger, invoker).
  `remove` / `remove --apply` (`TRIGGERS_REMOVAL_APPROVED=true`): cancella i trigger presenti e solo i binding registrati
  come aggiunti in `.local/release/staging-triggers-result.json`.

### Modifiche cloud del passo 3 (letture del 30/11/2026, da confermare con la prova a secco)

| Livello | Ruolo | Membro | Motivo |
|---|---|---|---|
| Progetto | `roles/eventarc.serviceAgent` | `service-1005755179074@gcp-sa-eventarc` | agente Eventarc, esiste ma senza ruolo |
| Progetto | `roles/pubsub.serviceAgent` | `service-1005755179074@gcp-sa-pubsub` | agente Pub/Sub, esiste ma senza ruolo; include il token OIDC per la consegna |
| Progetto | `roles/eventarc.eventReceiver` | `app-runtime` | ricezione eventi dell'account del trigger |
| Servizio (x8) | `roles/run.invoker` | `app-runtime` | solo su `on-entrance-scan-written`, `on-membership-created`, `on-membership-written`, `on-participant-created`, `on-participant-written`, `on-purchase-written`, `process-analytics-rebuild-job`, `process-send-location-job` |

Gia presenti: agenti Functions e Cloud Build; accesso di `app-runtime` a `MAILERSEND_API_KEY` (l'unico segreto dei
trigger su staging). Rifiutati dal guard: `run.invoker` ed `eventReceiver` di progetto all'account Compute predefinito e
`serviceAccountTokenCreator` di progetto all'agente Pub/Sub (proposte di Firebase CLI). Creazione: 8 funzioni gen2 con
servizio Cloud Run e trigger Eventarc (Firestore `nam5`, argomento e sottoscrizione Pub/Sub gestiti da Eventarc).

### Ordine e finestra tra creazione e merge

Prerequisiti: PR #73 unita e rilasciata su staging (il blocco email deve essere live), questa PR aggiornata su `main`
con CI verde. Poi prova a secco, approvazione, `create --apply` dal commit della PR, merge immediato.

- Rilascio tra creazione e merge (pipeline vecchia): `check` passa, lo `snapshot` si ferma ("function inventory
  changed", 138 contro 130) prima di ogni deploy. Nessuna modifica e nessun ripristino, ma staging resta rosso e quel
  commit non arriva in produzione finche non si rilancia dopo il merge. Anche `operation=rollback` si rifiuta.
- Merge prima della creazione: la nuova pipeline si ferma nel dry run del backend (binding mancanti) o allo `snapshot`
  (130 contro 138). Stesso esito: sicuro ma bloccante.
- Il rilascio del merge e la prima prova: inventario 138, stamp dei trigger uguali alle HTTP (lo strumento lo impone),
  8 invoker. La PR tocca `mcp-website/tests` (sito cambiato: deploy Hosting su staging) e `release.py` (produzione chiede
  l'approvazione e ridistribuisce lo stesso sito).
- Tra creazione e invoker (pochi secondi) un evento riceve 403 e va perso (retry disattivo): accettato su staging.

### Snapshot e rollback dopo l'attivazione

- Lo snapshot copre anche gli 8 servizi dei trigger; il ripristino automatico ne rimette revisioni, configurazione e
  versioni dei segreti. Non ripristina il trigger Eventarc (tipo di evento, percorso del documento, account, retry) ne
  l'IAM. E coerente solo perche questi vengono dai file di topologia (`triggers/`, decorator, `function_secrets.py`) che
  `verify_topology` esclude dai rilasci automatici: un rilascio automatico non puo cambiare i filtri.
- Gli snapshot presi prima dell'attivazione (130 servizi) non servono piu per il rollback manuale (inventario diverso,
  rifiuto); idem gli snapshot successivi dopo un `remove`. Il primo snapshot utile e quello del rilascio del merge.
- Rientro completo: `remove` (prima a secco), poi subito il revert della PR. Stessa finestra: nessun rilascio in mezzo.
- **Da fare prima del prossimo ri-baseline di staging:** `migrate_staging.py` accetta ancora solo 130 HTTP + SSR e con i
  trigger presenti si rifiuta (sicuro). Va esteso agli 8 trigger, oppure i trigger vanno rimossi e ricreati.

## Interruttore dei test email nella pipeline (richiesto dal proprietario)

- Spento per impostazione predefinita: senza una richiesta esplicita nessuna email.
- Accenderlo apre la finestra di invio; i test automatici la chiudono alla fine. Per le prove a mano di una nuova
  funzione il lancio manuale puo aprire la sola finestra, senza test: si richiude da sola alla scadenza.
- Rilascio da merge: acceso solo se la PR unita ha l'etichetta `test-email`, messa su indicazione del proprietario.
- Lancio manuale (`operation=deploy`): casella `email_tests`, predefinita spenta; i test girano anche se non c'e nulla
  da rilasciare.
- Job `email-tests` dopo `staging`, mai su produzione. Se acceso e fallisce, la produzione non viene richiesta; se
  spento non blocca nulla. Il riepilogo della run dice se i test sono stati eseguiti o saltati.
- Permessi: identita dedicata a questo job, solo progetto di staging, per scrivere ed eliminare i dati di prova e
  l'account Auth. I permessi Firestore non si limitano a singole raccolte: valgono sull'intero database di staging.
  E una modifica cloud da approvare insieme al passo 3.

### Implementazione (01/12/2026)

`scripts/ci/email_switch.py` (acceso o spento), `scripts/staging/email_tests.py` (prova e pulizia), job `email-switch` ed
`email-tests` in `release.yml`, job `email-tests` in `deploy-environment.yml`. Differenze rispetto al testo sopra:

- `email_tests` e una scelta `off | run | window`, non una casella, per coprire anche la sola finestra.
- Il job sta nel workflow riutilizzabile perche il provider WIF di staging ammette solo quel `job_workflow_ref`.
- Il destinatario e in Firestore (`staging_controls/email_test`), non in una variabile: i log delle run sono pubblici.
- Esiti letti da Firestore (invii registrati dai trigger, ricalcolo statistiche); log Cloud e casella non letti.
- Rilascio rapido o di emergenza: test saltati (staging non aggiornato). Etichette illeggibili: il job fallisce e la
  produzione non viene richiesta; avviare una nuova run manuale (non "Re-run jobs": il secondo tentativo non e
  utilizzabile per il rollback).
- L'etichetta vale per ogni PR unita dopo l'ultimo rilascio di produzione riuscito: una run in attesa annullata da un
  merge successivo, o una prova fallita, non fanno perdere la richiesta. Il lancio manuale segue solo la scelta.
- Pulizia: prima le eliminazioni (l'evento per primo), poi l'attesa delle statistiche; i segnali di annullamento sono
  ignorati durante la pulizia, ma il runner termina il processo dopo pochi secondi: possono restare `analytics_event` e
  i job statistiche della prova.

### Prerequisiti cloud (da approvare, nessuno creato)

| Cosa | Dettaglio |
|---|---|
| Account di servizio | `email-tests@mcp-website-dev-39539.iam.gserviceaccount.com` |
| Federazione | `roles/iam.workloadIdentityUser` solo su questo account, stesso principalSet del repository usato da `github-deploy`; provider invariato |
| Firestore | `roles/datastore.user` con condizione sul solo database `(default)`: vale su tutto il database di staging |
| Auth | ruolo personalizzato con `firebaseauth.users.get` e `firebaseauth.users.delete` |
| Storage | ruolo personalizzato con `storage.objects.delete` sul bucket, condizione sul prefisso `tickets/TEST EMAIL ` |
| GitHub | variabile `EMAIL_TEST_SERVICE_ACCOUNT` nell'Environment staging; etichetta `test-email` |
| Destinatario | una volta: `.venv/bin/python scripts/staging/email_tests.py set-recipient` (indirizzo da tastiera, gia autorizzato) |

La federazione ammette l'intero workflow riutilizzabile: l'identita separata limita cosa fa il job, non isola gli account
fra loro. Il primo run reale e la prova che i permessi elencati bastano.

## Limite alle email (richiesto dal proprietario: poche email, per non consumare la quota MailerSend)

- Gia presente (verificato nel codice e nella configurazione): 5 indirizzi esatti autorizzati, nessun dominio intero; un
  destinatario non autorizzato e rifiutato prima di chiamare MailerSend. `mail_service` e l'unico punto di invio.
- Regola del proprietario: si inviano email solo in due casi, sempre con l'interruttore: provare una nuova funzione
  sulle email, oppure verificare che l'invio funzioni.
  Quindi l'interruttore governa l'invio stesso su staging, non solo i test: da spento non parte nessuna email, nemmeno
  da un trigger o da un pulsante dell'admin. L'invio risulta non eseguito e il log ne dice il motivo.
- Nuovo, prima del passo 3, solo su staging in `mail_service`: invio ammesso se l'indirizzo e autorizzato, la finestra
  e aperta e non si sono superate 10 email nella giornata. Finestra con scadenza automatica (proposta 2 ore) e contatore
  su Firestore, aggiornato in transazione; se non si leggono, l'invio e rifiutato. Produzione invariata. Tocca
  `mcp-backend/functions`: il rilascio ridistribuisce tutte le funzioni backend. Aprire e chiudere la finestra non
  richiede rilasci.
- La prova del passo 4 puo usare fino a 10 email e parte solo con l'interruttore acceso.
- Il blocco deve essere distribuito su staging prima di accendere i trigger.

## Criteri di accettazione

- Staging ha 130 funzioni HTTP e 8 a eventi attive, 0 job a orario.
- Con l'interruttore acceso arrivano all'indirizzo autorizzato: email di partecipazione, tessera, luogo.
- Con l'interruttore spento nessuna azione su staging invia email; oltre 10 al giorno l'invio e rifiutato.
- Un rilascio ordinario successivo riesce.
- Nessuna funzione di produzione modificata.

## Rischi e rientro

| Rischio | Contromisura |
|---|---|
| Ricaricare i dati sintetici farebbe scattare i trigger | eliminare i trigger prima del caricamento, poi ricrearli |
| Scritture su dati sintetici generano email rifiutate e messaggi di errore salvati | rumore atteso; la prova controlla solo i propri documenti |
| Cicli o troppe istanze | limite di staging gia presente: massimo 5 istanze per funzione |
| La PR tocca `release.py` | la pipeline chiedera un'approvazione di produzione anche senza funzioni cambiate |
| Rientro | `activate_staging_triggers.py remove` (a secco, poi `--apply`) e revert della PR; il rollback del traffico non ripristina Eventarc |

Costo aggiuntivo atteso basso, non stimato.

## Approvazioni

1. Questo piano.
2. La creazione cloud del passo 3, dopo aver visto la prova a secco.


## Correzione preflight reale del 01/12/2026

Gli account di servizio gestiti da Google non appartengono al progetto consumer e non sono verificabili
con il precedente IAM GET. Il404 non prova che manchino. Il dry run ora elenca le due inizializzazioni
proposte (`pubsub.googleapis.com`, `eventarc.googleapis.com`) senza eseguirle; rifiuta servizi/progetti estranei.

Con autorizzazione specifica, apply inizializza solo queste identita prima dei binding, controlla il risultato
Service Usage ed eventuale operazione asincrona con timeout, poi rilegge IAM. Aggiunge e registra soltanto
binding manuali ancora mancanti e gia presenti nel piano autorizzato; conserva i ruoli automatici di Google.
`identity-pubsub` e `identity-eventarc` richiedono lo stesso TRIGGERS_APPROVED, sorgente pulita/pushata e
OAuth operatore di create. Nessun API enable e consentito: i prerequisiti devono essere gia abilitati.

Il piano aggiunge `service_identities` e `identity_rollback`; il risultato registra
`service_identities_attempted` e `service_identities_ensured`, anche nei fallimenti parziali.
Remove non cancella le identita Google-managed e non revoca i ruoli automatici come se fossero manuali.
Fonti primarie: [Google service account types](https://docs.cloud.google.com/iam/docs/service-account-types),
[Service Usage generateServiceIdentity](https://docs.cloud.google.com/service-usage/docs/reference/rest/v1beta1/services/generateServiceIdentity).
