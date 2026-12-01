# Primi cinque blocchi operativi e admin — piano integrato

**Stato:** approvato dall’owner il 01/12/2026 in chat: «va bene il piano mi convince, procediamo».
Approvazione del lavoro tecnico; restano i gate specifici descritti sotto.
**Richiesta:** owner, 01/12/2026: affrontare i primi cinque task della coda con using-superpowers e ai-native-sdlc.
**Obiettivo:** staging rappresentativo, rilasci rapidi riallineati, admin misurato e progressivamente paginato,
osservabilita verificata e confini backend piu chiari, mantenendo i contratti esistenti.
**Riferimenti:** `intent/intent.md` accettato; piani WS3, WS5 e trigger staging esistenti;
`docs/operations/RELEASE_FLOW.md`; regole lean dell'owner in AGENTS.md.

## Base verificata e limiti dell'evidenza

- Main `e742de807c97f0772d4522a977f6bf254fc66379`; release `46635307749` produzione SUCCESS.
  Postcheck 13/13, 142 funzioni ACTIVE, 3 Scheduler ENABLED, SSR 512 MiB; health sito e backend coerenti.
- Routing none/normal/fast/emergency attivo; fast salta staging, nessun riallineamento successivo.
- Unica PR aperta: #74,head `4995a79394fbac4329b16e84d40d9b333e48519f`;
  CI verde sul vecchio commit, non prova compatibilita con main attuale. Non unire prima dell'attivazione.
- Soci: paginazione client gia presente,25 righe predefinite, ma download completo. Ricerca substring
  su nome/email/telefono, filtri, ordinamenti e export sono globali. Acquisti: filtri/date e totali globali.
- Ultima sonda staging: prime risposte 5–6 s, successive 0,20–0,25 s; 401 senza handler, non misura admin autenticato.
  Il benchmark sintetico dimostra meno letture per eventi e acquisti filtrati, non una SLA cloud.
- Note WS3 discordanti: inventario cloud corrente da riconciliare prima di creare risorse.
  Nessun canale, allarme o billing export dichiarato attivo senza evidenza attuale.

## Scelta progettuale proposta

Cinque pacchetti verificabili separatamente, coordinati da questo piano; ordine tecnico:
**trigger staging → osservabilita/baseline → confini delle letture admin → prestazioni → sync staging**.
Le dipendenze impongono alcune sequenze; diagnosi/documentazione indipendenti possono proseguire insieme.

Alternativa unica PR/deploy: scartata, mescola attivazione IAM/topologia, modifiche pipeline e contratti dati.
Alternativa cinque grandi refactor paralleli: scartata, crea conflitti sugli stessi servizi/workflow.
La scelta proposta mantiene PR mirate e una review finale per ciascun blocco coerente, senza review per microtask.
Il programma non equivale alla chiusura dell'intero WS4: il primo perimetro WS4 sono le letture soci/acquisti.

## 1. Trigger ed email staging — #74

- [ ] Integrare main nella PR74 in un ramo isolato, conservando routing, guard 512 MiB e tutte le correzioni successive.
- [ ] Riconfermare inventario, account, API e piano IAM con dry run realmente di sola lettura.
- [ ] Presentare delta concreto: solo 8 trigger, binding mancanti mirati e invoker sui servizi interessati;
  nessuno Scheduler staging. Non applicare in base alla sola approvazione di questo documento.
- [ ] Dopo autorizzazione della finestra: attivare e unire nell'ordine previsto, senza release concorrenti;
  verificare nuovo inventario e impossibilita di creazioni/cancellazioni/IAM nei deploy ordinari.
- [ ] Provare email partecipante/tessera/location su dati sintetici con destinatari autorizzati,
  finestra temporanea e quota 10/giorno; controllare esiti e ripulire solo dati/Auth creati dalla prova.

**File:** PR74; `scripts/deployment/{release.py,firebase.cjs,cli-guards.cjs,activate_staging_triggers.py}`;
`docs/superpowers/plans/2026-11-29-staging-triggers.md`; test deployment e finestra email esistenti.
**Accettazione:** 8 trigger attivi con invoker corretti; Scheduler assenti; finestra chiusa dopo prova/fallimento;
nessun invio fuori allowlist, nessun cambiamento ai trigger di produzione. CI della nuova head obbligatoria.

### Ruling di integrazione del 01/12: identita gestite Google

Il dry run reale ha dimostrato che IAM GET nel progetto consumer non verifica gli account Google-managed:
risponde404 anche per GCF/CloudBuild gia usati. Non si interpreta questo risultato come identita assente.
Il planner propone esplicitamente le inizializzazioni Pub/Sub ed Eventarc, senza GET di esistenza o POST.
L'eventuale apply, soltanto dopo autorizzazione del delta, inizializza esclusivamente queste due identita
prima dei binding, verifica completamento/email, rilegge IAM e aggiunge solo binding ancora mancanti
compresi nel piano approvato. I ruoli automatici Google non vengono registrati come aggiunte manuali.
Tentativi e successi sono registrati, incluse interruzioni parziali. Le identita gestite persistono dopo remove.
Questa correzione non autorizza alcuna scrittura cloud. Fonte: [tipi di service account](https://docs.cloud.google.com/iam/docs/service-account-types).

## 2. Osservabilita e costi — WS3

- [ ] Riconciliare dashboard, 7 definizioni allarme, canali verificati, budget, dataset e tabelle billing.
  Controlli console/account semplici affidati all'owner con risorsa e risultato non segreto richiesti.
- [ ] Misurare admin autenticato: endpoint, numero campioni, p50/p95, letture/aggregazioni, payload;
  distinguere prima richiesta, startup dimostrato dai log e richieste calde. Nessun token nei log.
- [ ] Provare filtri/allarmi contro log reali recenti e casi sintetici, inclusi errori checkout e invii location;
  distinguere guasti tecnici da rifiuti previsti. Aggiornare le definizioni solo dove l'evidenza mostra lacune.
- [ ] Preparare applicazione idempotente e delta; applicare solo le risorse autorizzate.
  Owner conferma destinatario/canale e abilita eventuale billing export dalla console.

**File:** `scripts/observability/{apply_monitoring.py,summarize_requests.py,monitoring/}`;
`scripts/tests/test_monitoring_definitions.py`; catalogo risorse e piano WS3 esistenti.
**Accettazione:** inventario datato coerente; notifiche provate al canale concordato; export con dati leggibili
oppure dipendenza owner esplicita, senza dichiararlo completato; baseline autenticata confrontabile.

**Stato 01/12 sera:** inventario riconciliato (budget escluso: API disattivata) e misura autenticata raccolta, vedi
[catalogo risorse](../../operations/ENVIRONMENT_RESOURCE_CATALOG.md#osservabilità-e-costi-ws3) e
[piano WS3](2026-11-03-ws3-request-observability.md). Restano canale, 7 allarmi, billing export, budget e la lacuna
sugli errori 409/400 del checkout.

## 3. Confini backend — prima parte WS4

- [ ] Mappare dipendenze dei GET soci/acquisti e riusare i Protocol/repository gia presenti.
- [ ] Separare le letture necessarie all'admin dalle dipendenze di generazione documenti, email e scrittura,
  solo dove la profilazione dimostra caricamenti superflui; nessun framework/astrazione generale nuova.
- [ ] Conservare DTO, errori, autorizzazioni, export pubblici e comportamento di create/update/renew/merge.
- [ ] Caratterizzazione prima del refactor, test dopo, avvio isolato e prima richiesta autenticata senza
  import di provider estranei. Rendere espliciti i punti WS4 restanti, senza dichiarare ristrutturato tutto il backend.

**File:** `api/admin/{members_api.py,purchases_api.py}`; servizi membership/purchases,repository e
`interfaces/repositories.py` solo dove necessario; test API/service/startup esistenti.
**Accettazione:** contratti invariati, nessuna perdita nei dati legacy, percorsi di scrittura protetti dalle regressioni;
profilo import e primi GET confrontabili, non solo spostamento del lavoro al primo handler.

**Stato 01/12 sera:** il primo GET soci importava l'SDK MailerSend. Ora l'SDK si carica al primo uso
(`clients/_mailersend_sdk.py`; sostituto offline in `clients/_mailersend_stub.py`) e il test isolato copre anche i soci.
In locale (Python 3.11, SDK installato, mediana di 9 esecuzioni per i soci) la somma dei tempi di import passa da 351 a
261 ms; i moduli presenti solo nei soci rispetto agli acquisti da 158 a 41. Non e una misura cloud. Un ambiente senza
l'SDK installato non rileva il problema se si controllano solo i moduli caricati.

Punti WS4 ancora aperti, rilevati con ricerca testuale e senza audit completo:

- Firestore/Storage usati fuori dai repository: `api/admin/members_auth_api.py`, `api/decorators/active_event.py`,
  `services/events/documents_service.py`, `services/memberships/pass2u_service.py`,
  `services/soundcloud/soundcloud_service.py`, `triggers/{cleanup,new_year,registration}_trigger.py`,
  `utils/pdf_template.py`.
- Provider chiamati direttamente dai servizi: PayPal in `services/payments/` (refactor pagamenti fuori perimetro),
  HTTP in `services/gender/` e `services/soundcloud/`.
- Pacchetti con import immediati (`services/{memberships,communications,core}`, `clients`, `repositories`): residuo
  locale sui soci circa 8 ms, non giustifica altro intervento ora.

## 4. Prestazioni admin — secondo blocco WS5

- [ ] Definire contratto opt-in per pagine server soci/acquisti, mantenendo le risposte legacy senza opzioni.
  Page size predefinita 25, massimo 100; cursori validati e legati a filtri/ordinamento, tie-breaker stabile.
- [ ] Prima del codice, verificare fattibilita di ogni ordinamento/ricerca attuale con campi e indici esistenti.
  Ricerca substring globale, totali e export non possono diventare silenziosamente limitati alla pagina.
  Se servono backfill/campi derivati/migrazioni, presentare delta e rollback per autorizzazione specifica.
- [ ] Implementare pagine limitate lato database sui percorsi supportati, richiesta cancellata o ignorata
  quando arriva una risposta di filtri precedenti, reset cursore al cambio filtro e navigazione corretta.
- [ ] Export completo esplicito, totali calcolati sull'intero filtro; conservare compatibilita dei chiamanti
  dettaglio evento/codice sconto. Eventuali fallback costosi restano misurati e documentati.
- [ ] Ottimizzare ulteriormente startup solo in base alla baseline; nessun cambio CPU/concorrenza/min instances.

**File:** DTO e GET admin esistenti, repository e servizi soci/acquisti; servizi frontend;
`hooks/useAdminMemberships.js`; pagine admin soci/acquisti; contratti/test e benchmark sintetico.
**Accettazione:** niente righe perse/duplicate a dataset fermo, errori chiari per cursori invalidi;
filtri, ricerca, ordinamenti, totali ed export globali corretti; payload massimo 100 righe;
letture dei percorsi indicizzati proporzionali alla pagina con evidenza su corpus crescente.
Modifiche concorrenti durante navigazione: semantica dichiarata e testata, senza promessa di snapshot immutabile.
Nessun obiettivo numerico di latenza cloud inventato: risultati prima/dopo e numerosita dei campioni nel piano WS5.

## 5. Riallineamento staging dopo fast/emergency

- [ ] Dopo produzione riuscita, accodare sync staging-only del piu recente candidato pubblicato e verificato,
  riusando manifest/provenienza/CI/digest/512 MiB/guard esistenti; mai distribuire main non ancora verificato.
- [ ] Accorpare richieste superate; preservare staging che ospita gia un candidato piu recente;
  serializzare con i rilasci ordinari e ricontrollare la condizione sotto lo stesso lock del deploy.
- [ ] Un rilascio nuovo puo superare un sync ancora pendente; nessuna cancellazione di un deploy gia in corso.
- [ ] Fallimento sync visibile come staging non allineato, senza rollback della produzione riuscita,
  senza nuova approvazione/deploy produzione e senza apertura implicita della finestra email.
- [ ] Provare matrice: fast/emergency riusciti/falliti, normali, doppio fast, candidato staging piu recente,
  sync obsoleto, race tra controllo e deploy, annullamento, errore auth/provenienza e rollback.

**File:** `.github/workflows/release.yml`, riuso deploy-environment, classifier/nuovo helper minimo
in `scripts/deployment/`, test routing/workflow/deployment e RELEASE_FLOW esistenti.
**Accettazione:** nessuna attesa staging prima della produzione rapida; nessun downgrade di staging;
nessun writer concorrente; nessun ruolo/grant piu ampio per la sincronizzazione.
La coda puo ritardare rilasci successivi se un deploy e gia iniziato: il programma non promette preemption sicura.

## Verifica, deleghe e gate

- [ ] Ogni pacchetto: regressioni RED/GREEN, controlli locali pertinenti, suite completa in CI;
  prove emulatore per query/contratti, screenshot solo per paginazione/UI modificata.
- [ ] Una review indipendente Sol high del blocco coerente prima del merge; eventuali batch meccanici Luna
  con ownership esclusiva. Prima delle deleghe, definizione funzionale versionata e dispatch annunciato;
  risultati e verifiche in MODEL_USAGE_LOG. Nessuna delega eseguita durante la preparazione di questo piano.
- [ ] Staging completo prima dei cambi backend/pipeline; produzione sempre con autorizzazione esplicita
  riferita al candidato verificato. L'autorizzazione del rilascio precedente non si estende a questo programma.
- [ ] Attivazione trigger/IAM, notifiche/destinatari, billing, migrazioni e dati mantengono i gate specifici.
  Questo piano autorizza preparazione e codice nei limiti accettati, non grant/cancellazioni o invii reali generici.
- [ ] Prima del successivo workstream comunicare esiti e considerazioni all'owner, come richiesto da AGENTS.md.
  La preparazione indipendente puo continuare in attesa di un input esterno; mai oltrepassarne il gate.
- [ ] Aggiornare i documenti esistenti con prove e stato; dopo un checkpoint handoff massimo 300 parole.

## Fuori perimetro

Redesign WS9, immagini/storage WS6, scelta/migrazione piattaforma WS8, nuovi provider, istanze minime,
refactor dei pagamenti/autorizzazioni, nuovi Scheduler staging e cancellazione di dati di produzione.
