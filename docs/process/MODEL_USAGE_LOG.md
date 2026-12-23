# Registro di utilizzo dei modelli

Data della ripresa: 2026-10-25. Branch di esecuzione:
`core-ws1-environment-safety`, worktree `.worktrees/core-ws1`.

Il coordinatore delle sessioni su ChatGPT/Codex usa **GPT-6.1 Sol**; su Claude
Code si usa lo schema Opus/Sonnet/Haiku di `AGENTS.md`. Le righe sotto sono
tutte di sessioni ChatGPT/Codex; le nuove righe indicano la piattaforma. Questo registro
conta incarichi effettivamente delegati, non token, chiamate interne o costi.
La sessione non espone un contatore affidabile di consumo per singolo agente.

| Modello | Incarico delegato | Effort | Stato ed evidenza |
|---|---|---|---|
| Sol 6.1 | `baseline_review_sol`: review indipendente della base pre-WS1 | high | Conclusa: 85 test passati, nessun rilievo bloccante |
| Luna 6 | `toolchain_bootstrap_luna`: bootstrap e test del toolchain | medium | Concluso e corretto dopo review Sol; 7 test finali passati, installazione reale verificata da Sol |
| Luna 6 | `sender_test_migration_luna`: aggiornamento meccanico dei test Sender | medium | Concluso; Luna non ha eseguito i test per un percorso Python errato; Sol ha corretto un caso e verificato il perimetro, 143 test passati prima dell'ulteriore caso allowlist |
| Luna 6 | `pass2u_fake_luna`: fake e factory Pass2U | medium | Concluso: 8 test passati; Sol ha integrato e verificato il perimetro provider, 82 test passati |
| Luna 6 | `build_fixture_luna`: server locale di risposte fixture | medium | Concluso: 3 test passati, riletti e rieseguiti da Sol insieme agli altri test frontend |
| Luna 6 | `github_guide_luna`: guida operativa GitHub Actions | medium | Conclusa; riletta da Sol, verifica dei link passata |
| Luna 6 | `docs_links_luna`: controllo dei link Markdown e test comportamentali | medium | Concluso; Sol ha riletto codice e rieseguito i 3 test, passati |
| Luna 6 | `operations_docs_luna`: catalogo risorse e transizione credenziali | medium | Concluso; Sol ha confrontato il catalogo con la policy e verificato i link |
| Luna 6 | `newsletter_tests_luna`: migrazione test newsletter ai DTO e repository attuali | medium | Concluso; da 17 falliti a 21 passati, revisione e riesecuzione Sol |
| Luna 6 | `communication_api_tests_luna`: migrazione test API comunicazioni e impostazioni | medium | Concluso; Sol ha revisionato e rieseguito i 29 test, passati |
| Luna 6 | `scanner_tests_luna`: verifica CLI scanner e redazione in repository temporanei | low | Concluso; Sol ha revisionato e rieseguito i 5 test, passati; nessuna modifica allo scanner |
| Luna 6 | `sender_routes_tests_luna`: aggiornamento percorsi mock Sender | low | Concluso; Sol ha revisionato e rieseguito 20 test, passati |
| Luna 6 | `membership_api_tests_luna`: migrazione test API membership ai DTO attuali | medium | Concluso; revisionato da Sol con correzione del nome di un test e rimozione di un mock inutile; suite completa verde |
| Luna 6 | `purchase_contract_tests_luna`: migrazione test acquisti ai DTO attuali | medium | Concluso; revisionato da Sol, corretto il campo nel test del tipo non valido; suite completa verde |
| Luna 6 | `event_fixture_repairs_luna`: fixture eventi, location e ticket | medium | Concluso; 37 test passati, diff revisionato da Sol; suite completa verde |
| Luna 6 | `inactive_workflow_docs_luna`: template futuri inattivi e stato documentazione | low | Concluso; Sol ha corretto i project ID abbreviati, verificato YAML, blocchi di esecuzione e link; nessun deploy implementato o abilitato |
| Sol 6.1 | `ws1_final_review_sol`: unica review indipendente dell'intero branch WS1 | high | Conclusa; 3 Important, nessun Critical/Minor. Sol coordinatore ha corretto tutti e tre con regressioni RED→GREEN; nessuna seconda review |
| Sol 6.1 (Codex) | `local_seed_review_sol`: review circoscritta del seed Auth locale richiesto dal proprietario | high | Conclusa; 1 Important sull'attesa di Auth all'avvio, accettato e corretto dal coordinatore con regressione RED→GREEN. Verifica finale: 685 test backend e 24 frontend passati; lint mirato pulito. Login e accesso admin confermati dal proprietario il 2026-10-27, non verificati indipendentemente nel browser |

Totale registrato: **15 incarichi a Luna e 3 review delegate a Sol**,
oltre al lavoro del coordinatore Sol nella conversazione principale.

Ultima verifica delle suite Sol: **685 test backend e 24 frontend passati, zero fallimenti**;
build ed emulatori passati nella verifica Core precedente al seed. Login locale
confermato dal proprietario il 2026-10-27. Core locale pronto per revisione del proprietario;
CI remota e deploy non eseguiti. Audit Gitleaks storico:
12 segnalazioni classificate nel rapporto separato del worktree. Chiavi private
disabilitata/assente verificate su IAM; MailerLite ritirato e progetto OAuth
legacy non più esistente su conferma del proprietario. Il proprietario ha
rinviato le modifiche alle restrizioni Firebase. Nessun valore segreto riportato.

Sol ha implementato e integrato le parti che richiedono giudizio: matrice
ambienti, sicurezza credenziali, startup Firebase, gateway PayPal, policy mail
e Sender, collegamento degli altri provider e protezioni della build frontend.

Ogni nuova delega sarà annunciata in chat con modello, incarico e motivo;
al ritorno verranno comunicati esito, verifica e correzioni. Nessun importo o
numero di token verrà stimato a partire dal conteggio dei task.

## WS2 — contratti API

Esecuzione nativa coordinatore, senza deleghe di implementazione.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `ws2_final_review_sol`: unica review indipendente del branch WS2 | high | Conclusa; tre Important accettati e corretti dal coordinatore con tre regressioni RED→GREEN. Suite frontend finale 39 passati, inventario confermato. Una sola review indipendente; prova Firebase reale PASS, exit 0 riportato dal proprietario. |

Conteggio WS2: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## WS2 — ritiro riferimenti API obsoleti

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Luna 6 | `obsolete_api_cleanup_luna`: rimozione meccanica di quattro riferimenti e due servizi frontend senza consumatori | low | Interrotto dal limite di utilizzo dopo test RED e modifiche ai file. Il coordinatore ha revisionato e completato il diff: 40 test frontend passati, gate 126 riferimenti/128 export/zero eccezioni/zero errori; lint mirato e scanner passati. Build passata. Diff accettato con correzione del commento sulle eccezioni; nessun nuovo tentativo delegato. |

Conteggio di questo intervento: 1 incarico Luna, 0 review delegate Sol; review del diff al coordinatore. Token e costi non disponibili.

## WS3 — osservabilità HTTP

Esecuzione nativa, nessuna delega di implementazione.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `ws3_observability_review_sol`: unica review finale su privacy, contratti HTTP e autenticazione | high | Conclusa pulita, nessun rilievo. Il revisore ha rieseguito 23 test backend mirati e 9 test del verificatore HTTP. Coordinatore: 709 backend e 42 frontend passati. Proprietario: smoke Firebase PASS, exit 0. Nessuna seconda review. |

Conteggio WS3: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## Staging — matrice dei casi sintetici

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Luna 6 | `staging_case_index_luna`: inventario in sola lettura dei casi nei test partecipanti e sconti | low | Concluso; nessun file modificato e nessun test eseguito. Coordinatore: riferimenti controllati, risultati accettati e integrati nel piano; interpretazione di pagamenti, autorizzazioni, ingressi e statistiche mantenuta al coordinatore. Verifica documentale finale del 2026-11-07: 105 ID scenario univoci, link locali esistenti e nessun errore di whitespace. |

Conteggio della matrice: 1 incarico Luna, 0 review delegate Sol.
Token e costi non disponibili. I 105 scenari sono definiti, non eseguiti.

## Staging — generatore e importazione locale — 2026-11-07

Implementazione del coordinatore: nessuna delega meccanica, poiché il lavoro
tocca relazioni, importi, stati e limiti delle scritture.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `synthetic_generator_review_sol`: unica review indipendente di generatore, caricatore emulatori e relativi test | high | Conclusa: 1 P1 (regole fuori dalla directory progetto Firebase), 2 P2 (documenti residui tra seed diversi, token storici fuori cronologia/durata). Tutti accettati e corretti dal coordinatore con regressioni RED→GREEN. Revisore: 23 test mirati passati prima delle correzioni. Coordinatore: 33 test scripts/tests passati dopo correzioni, export completo verificato offline, configurazione verificata con CLI Firebase installata, scanner segreti zero finding. Successiva regressione sui metadati RPC: 34 test strumenti passati. Vittorio ha poi riportato importazione e rilettura di 53684 documenti negli emulatori, codice 0; esito del proprietario, non rieseguito dal coordinatore. Nessun cloud/Auth/mail modificato. |

Conteggio generatore: 0 incarichi Luna, 1 review Sol. Token e costi non
disponibili. Nessuna seconda review. Le verifiche offline non equivalgono
all'esecuzione della matrice API o alla prova reale nell'emulatore.

## Staging — review API interrotta e audit utilizzo — 2026-11-08

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `synthetic_api_review_sol`: review circoscritta di fixture API/statistiche e runner | high | Interrotta da usage limit, non conclusa. Nota parziale: gli stati parametrizzati vengono dalla funzione di produzione che si vuole verificare; serve un elenco atteso indipendente. Nessuna approvazione della review e nessun nuovo tentativo. Nessuna esecuzione emulatori dal revisore. |

Conteggio batteria API: 0 deleghe Luna, 1 review Sol incompleta. Il
coordinatore ha eseguito 39 test strumenti, 44 unit test collegati e collection
di 23 nuovi scenari; non sono 23 scenari runtime superati. Sviluppo sospeso
durante l'indagine richiesta da Vittorio, senza modifiche cloud.

Per questa indagine sono disponibili contatori nativi Codex: non sono stime
da numero di incarichi. All'ultimo «vai procedi» risultava già usato il 64%
della finestra di 300 minuti. La review iniziò all'89%, arrivò al 99% e fallì
per limite. Nel tratto esaminato: 22 eventi usage distinti del coordinatore
Sol medium e 13 della review Sol high. Contesto coordinatore fino a 287527
token per chiamata nel tratto, in larga parte cached. Questi input ripetuti
non sono nuovi token distinti né unità di quota fatturate.

Configurazione locale osservata: service_tier=priority. Possibile Fast da
verificare nel client; tier effettivamente servito non disponibile nel record
del turno. Nessuna configurazione o policy modificata. Numeri dettagliati e
limiti interpretativi in `.local/staging/usage-audit.json`, escluso da Git.

Indicazioni per la ripresa: passaggio di consegne breve in chat nuova, letture
mirate, un'unica review del blocco completo e verifica del tier Standard.
Caveman comprime le risposte: non limita da solo contesto, ragionamento o
numero di chiamate. Nessuna percentuale di risparmio o costo stimato.

## Staging — ripresa batteria API — 2026-11-09

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `synthetic_api_completion_review_sol`: review circoscritta della batteria API, fixture, runner e collegamento CI | high | Conclusa senza rilievi; accettata dal coordinatore. Revisore: 5 test del runner passati, sola lettura, nessuna esecuzione emulatori o operazione cloud. Coordinatore: sei stati letterali indipendenti al posto dei casi derivati da `PurchaseStatus.invalid_statuses()`; 39 test strumenti e 35 unitari acquisti/statistiche passati, 23 casi API raccolti, scanner zero segnalazioni, diff check pulito. Esecuzione API negli emulatori ancora da confermare dal proprietario. |

Conteggio ripresa: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

Vittorio ha eseguito `scripts/staging/test_emulator.py --api` e riportato
**23 test passati**, un warning HarfBuzz, codice 0 e arresto pulito degli
emulatori. Esito runtime del proprietario, non rieseguito dal coordinatore.
Questo chiude la prima batteria API; non dimostra tutti i 105 scenari,
autenticazione reale, provider reali o staging cloud.

## Pagamenti — errori e retry API — 2026-11-09

Implementazione nativa del coordinatore: test su stati intermedi di pagamento,
nessuna delega meccanica e nessuna modifica applicativa.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `payment_failure_api_review_sol`: review finale del diff test/fixture PAY-05/07/08/09 | high | Conclusa senza rilievi, accettata dal coordinatore. Revisore: handler, service, repository e statistiche verificati; costruzione ApiException, confini importi e diff check confermati offline. Sola lettura e nessuna esecuzione emulatori. Coordinatore: 29 test unitari collegati passati, 35 casi API raccolti (12 nuovi), scanner zero segnalazioni, diff check pulito. Vittorio ha poi riportato 35 test API passati, un warning HarfBuzz, codice 0 e arresto pulito degli emulatori; esito del proprietario, non rieseguito dal coordinatore. |

Conteggio blocco: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## Sconti — checkout API e utilizzi — 2026-11-09

Implementazione nativa del coordinatore nel perimetro pagamenti, senza
modifiche applicative né deleghe meccaniche.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `discount_api_review_sol`: review finale dei test DIS-01/03/04/05/07 e relative fixture | high | Conclusa senza rilievi, accettata dal coordinatore. Revisore: flussi reali DTO/handler/service/repository, formule e claim/retry verificati; sintassi Python e diff check puliti. Nessuna esecuzione emulatori dal revisore. Coordinatore: 27 test unitari collegati passati, scanner zero segnalazioni e diff check pulito; corretto un import test non compatibile con import-mode=importlib. Successivamente ispezionato il report locale `.local/staging/api-results.xml` del 2026-11-09T20:18:05+01:00: 51 test, zero failure/error/skipped, inclusi 16 casi sconto. Il coordinatore non ha riavviato gli emulatori; il report non certifica separatamente exit code del runner o arresto degli emulatori. |

Conteggio sconti: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## Sconti — limiti e totale zero — 2026-11-09

Estensione nativa del coordinatore, 13 nuove istanze DIS-02, senza codice
applicativo modificato. Il caso a totale zero è una caratterizzazione fake.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `discount_boundary_review_sol`: review finale dell'estensione DIS-02 | high | Conclusa senza rilievi, accettata dal coordinatore. Revisore: contratti sconti/capture/persistenza/statistiche, default fee e preservazione del retry dopo claim verificati; sintassi e diff check puliti. Nessuna esecuzione emulatori/cloud dal revisore. Coordinatore: 27 test unitari collegati passati, scanner zero segnalazioni e diff check pulito; successivamente ispezionato il JUnit locale del 2026-11-09T20:47:56+01:00: 64 test, zero failure/error/skipped, con 8 invalidi e il caso totale zero presenti, oltre ai 4 parametri validi aggiunti. Emulatori non riavviati dal coordinatore. Il report non certifica separatamente exit code del runner e arresto degli emulatori. |

Conteggio limiti: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## Concorrenza — PAY-12 / DIS-06 — 2026-11-09

Implementazione nativa, nessuna delega Luna. Proprietario: review Sol medium
fino a nuova indicazione (override di high). Nessuna modifica applicativa.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / Sol 6.1 | `concurrent_checkout_review_sol`: unica review finale di test PAY-12/DIS-06, chiave SDK e regole aggiornate | medium | Conclusa con due rilievi P2 sui test, entrambi corretti e accettati dal coordinatore: ID partecipante generato distinto da membershipId; timeout executor non sufficiente, sostituito da deadline del processo dedicato. Self-check offline con worker bloccati: processo figlio termina con exit 124, senza emulatori/network. Dopo le correzioni: 66 casi API raccolti, 34 unitari collegati passati. Runtime eseguito dal proprietario (exit 1 riportato); JUnit locale 2026-11-09T21:43:48+01:00 ispezionato dal coordinatore: 66 casi, 65 passati, 1 failure PAY-12 su due purchase anziché una; zero error/skipped. DIS-06 passa, incluso perdente catturato senza purchase e retry senza ricattura. Nessun fix applicativo; arresto emulatori non attestato dal JUnit. |

Conteggio dispatch effettivi: 0 incarichi Luna, 1 review Sol. Token e costi non disponibili.

## PAY-12 — claim atomico della capture — 2026-11-09

Implementazione del coordinatore, nessuna delega Luna (stato di pagamento e
concorrenza). Una review delegata a un sotto-agente (effort medium, modello
predefinito dell'host, non `gpt-6.1-sol`): nessun Critical, 2 Important e
2 Minor; corretti test del service sul perdente, codice del retry esaurito e
`Aborted`. Conteggio: 0 incarichi Luna, 1 review delegata. Token e costi non
disponibili.

## Handoff refresh — 2026-11-11

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / GPT-6 Luna | Aggiornamento conciso di `docs/process/NEXT_SESSION.md` e append di questo log, con facts forniti dal coordinatore | low | Modifiche documentali limitate; `git diff --check` passato; Sol ha letto e accettato i documenti. |

Conteggio dispatch effettivi nel blocco: 1 incarico Luna; accettato da Sol. Token e costi non disponibili.


## DIS-06 — prenotazione sconto prima della capture — 2026-11-11

Implementazione del coordinatore; nessuna delega Luna perché il blocco tratta
stati di pagamento e concorrenza.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `dis06_reservation_review_sol`: unica review finale su prenotazione, rilascio, scadenza e failure window | medium | Conclusa: un Important sulla riduzione admin del limite sotto le prenotazioni vive, riprodotto RED e corretto con CAS; nessun Minor. Coordinatore: 768 unitari, 39 test script, 72 API, 6 integrazione sconti passati; 20 corse concorrenti da 3 scenari (60/60). Lock timeout runtime risolto dopo la review sostituendo le transazioni con batch condizionati alla versione; verificati retry CAS e aggiornamenti atomici delle ricevute. Runner emulatori exit 0 e arresto pulito. Scanner zero segnalazioni; nessun cloud/provider reale o CI remota. Esito della review accettato e corretto dal coordinatore; nessuna seconda delega. |

Conteggio dispatch effettivi nel blocco: 0 incarichi Luna, 1 review Sol.
Token e costi non disponibili.


## Recupero controllato ordini — 2026-11-11

Implementazione nativa del coordinatore, nessuna delega Luna: stato pagamento,
concorrenza e permessi richiedono Sol. Approvato in chat dal proprietario.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `order_recovery_review_sol`: unica review finale recupero admin, deduplica condivisa, ricevute sconto, auth e failure window | medium | Conclusa: 4 Important (lookup soci estranei, dati salvati malformati, prezzi locali non finiti, metadati legacy alterati), tutti riprodotti RED e corretti dal coordinatore; nessun Critical/Minor. Esito accettato e corretto, nessuna seconda delega. Verifica finale: 826 unitari, 39 test script, 107 API, 6 integrazione sconti e 20×6 scenari concorrenti (120/120), tutti passati; runner emulatori exit 0 e arresto pulito. Scanner zero segnalazioni, diff check pulito. Nessuna CI remota/cloud/provider reale. |

Conteggio dispatch effettivi: 0 incarichi Luna, 1 review Sol. Token/costi non disponibili.


## PAY-10 — cattura non verificabile — 2026-11-11

Implementazione nativa del coordinatore (pagamenti), nessuna delega Luna.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `pay10_review_sol`: unica review finale su importi, totale assente, final_capture e conservazione dell'incasso | medium | Conclusa: 1 Important (amount non-oggetto prima della persistenza) e 1 Minor sui limiti Decimal, riclassificato Important dal coordinatore per la violazione della tolleranza monetaria. Entrambi riprodotti RED e corretti; nessun rilievo differito. Review ripresa sullo stesso incarico dopo interruzione, nessuna seconda delega. Esito accettato e corretto dal coordinatore: 849 unitari, 39 test script, 151 API e 6 integrazione sconti passati; emulatori exit 0 e arresto pulito. Scanner zero segnalazioni e diff check pulito. Nessuna CI remota/cloud/provider reale. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## DIS-08 — tessera inclusa e sconti — 2026-11-12

Regola confermata dal proprietario; implementazione nativa del coordinatore,
52 nuove prove API, nessuna modifica applicativa o agli importi. Nessuna delega
Luna per la verifica congiunta di pagamenti, rinnovi e contabilità.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `dis08_review_sol`: unica review finale su formule incluse, dati socio, quote/storico e retry | medium | Conclusa senza Critical/Important/Minor, accettata dal coordinatore. 52 nuovi casi, 203/203 API, 849 unitari e 39 script passati. Verificati lordo richiesto reale, dati/storico socio, soci attivi e retry invariato; anche capture senza impostazione quota per i soci correnti. Primo errore fixture (email .test) corretto prima della review. Runner emulatori exit 0 e arresto pulito; scanner zero segnalazioni e diff check pulito. Nessuna modifica applicativa, cloud/provider reale o prova CI remota. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## OPS-07 — pulizia ordini e corsa con capture — 2026-11-12

Implementazione nativa del coordinatore; nessuna delega Luna per logica di
pagamento, cancellazione e concorrenza.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `ops07_review_sol`: unica review finale su timestamp, eligibility cleanup, marker pre-provider e CAS delete | medium | Conclusa senza Critical/Important/Minor, accettata dal coordinatore. Successivo controllo autore: quattro forme list/map di metadati riprodotte RED e corrette con confronti conservativi; nessuna seconda delega. Verifica finale 885 unitari, 39 script, 224 API e 6 integrazione sconti verdi, exit 0 e arresto pulito. Scanner zero segnalazioni e diff check pulito. Nessun cleanup cloud, deploy o provider reale. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## EVT-03 — disponibilità evento nel checkout — 2026-11-12

Implementazione nativa del coordinatore: controlli su pagamenti e recupero,
nessuna delega Luna. Regola sold_out/coming_soon/ended confermata dall'owner.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `event_availability_review_sol`: unica review finale del gate condiviso, create/capture, recovery e retry completato | high | Conclusa senza rilievi; accettata dal coordinatore. Verifiche eseguite dal coordinatore: 888 unitari, 233 API passati, exit 0 e arresto pulito emulatori, scanner 0 e diff check pulito. Review ha letto l'evidenza senza rieseguire le suite. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## EVT-04 — prenotazione posti e capienza — 2026-11-12

Implementazione nativa coordinatore: pagamenti, concorrenza e recovery; 0 deleghe Luna.
Regole owner: admin libero, hold intero gruppo alla creazione per 10 minuti,
capienza zero/assente blocca online; piano approvato in chat.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `event_capacity_review_sol`: unica review finale CAS posti, create/capture, provisioning/recovery e cleanup | high | Conclusa con 1 P1 (ricreazione posti da hold consumed dopo delete/rivendita) e 1 P2 (sconto impegnato da capture scaduta). Accettati e corretti dal coordinatore con regressioni RED→GREEN; nessuna seconda delega. Verifica finale coordinatore: 888 unitari, 268 API, 6 integrazioni sconti passati, JUnit zero failure/error/skip, emulatori exit 0 e arresto pulito; scanner 0 e diff check pulito. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## MEM-03/04 — validità membership uniforme — 2026-11-12

Regola anno corrente E flag valido approvata in chat. Implementazione nativa
coordinatore: ammissione, pagamenti e contabilità; nessuna delega Luna.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `membership_validity_review_sol`: unica review finale della regola condivisa, conteggi e controllo create/capture/rinnovo | high | Conclusa con 1 P1 (target duplicati per stessa email fallivano dopo primo rinnovo) e 1 P2 (preflight validava ID diverso dopo riassegnazione email). Accettati e corretti dal coordinatore con 4 regressioni RED→GREEN; nessuna seconda delega. Finale: 888 unitari, 287 API (19 nuovi), 6 integrazioni sconti passati; JUnit zero failure/error/skip, emulatori exit 0/arresto pulito, scanner 0 e diff check pulito. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi: 0 Luna, 1 review Sol. Token/costi non disponibili.


## OPS-01 — identità e permessi area personale — 2026-11-12

Piano approvato in chat dopo probe Auth reale emulato. Implementazione nativa
coordinatore: autorizzazione e claim concorrenti; nessuna delega Luna.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `ops01_identity_review_sol`: unica review finale identità JWT/UID, primo link verificato, preferenze CAS e guardie emulatori | high | Conclusa senza rilievi; accettata dal coordinatore. Evidenze eseguite dal coordinatore:888 unitari,44 script,57 Auth Emulator senza bypass verifier,287 API,36 integrazioni membri,6 integrazioni sconti,2 smoke Python e client smoke HTTP completo passati. JUnit zero failure/error/skip, runner exit0/shutdown pulito, scanner0/diff pulito. Review ha letto le evidenze senza duplicare suite. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi:0 Luna,1 review Sol. Token/costi non disponibili.


## OPS-02 — metodi HTTP e contratti richiesta — 2026-11-12

Blocco autorizzato dal proprietario in chat. Diagnosi checkout e correzioni
a cura del coordinatore; matrice ripetitiva dei contratti delegata a Luna.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops02_contract_matrix`: test su metodi errati e body non validi nelle API core elencate nel test | medium | Conclusa:352 test mirati passati; Sol ha corretto l’assunzione del mock su create_membership (validazione nel service prima della repository), letto il diff e accettato il risultato. Nessuna modifica applicativa delegata. |

| Codex / gpt-6.1-sol | `ops02_final_review`: unica review finale dei contratti HTTP/DTO e del preflight checkout | high | Conclusa senza rilievi; accettata dal coordinatore. Verificati1240 unitari (352 nuovi),44 script,329 API (42 nuovi),2 smoke Python e client HTTP emulato PASS; JUnit API zero failure/error/skip, exit0/shutdown pulito. Scanner sorgenti modificati0/diff pulito. Review ha letto le evidenze senza rieseguire suite. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.


## OPS-03/05 — invii tessere, ticket e omaggi — 2026-11-12

Proseguimento richiesto dal proprietario in chat; solo prove locali/provider fake.
Diagnosi trigger e policy degli esiti incerti a cura del coordinatore.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops05_omaggio_tests`: lotto di test emulatori su contatori, skip/reinvio, fallimenti e allegati stub | medium | Conclusa:5 caratterizzazioni verdi e1 regressione RED di sovrascrittura durante invio. Sol ha letto/accettato il test e corretto la persistenza con scritture mirate; nessuna modifica applicativa delegata. |

| Codex / gpt-6.1-sol | `ops03_05_final_review`: unica review finale di trigger, claim invio, retry manuale e scritture mirate | high | Conclusa con1 P2: claim membership interrotto da scrittura concorrente non-trigger. Accettato dal coordinatore, riprodotto con2 RED e corretto con4 riletture/precondizioni prima dei provider; nessuna seconda delega. Finale1243 unitari,348 API (19 nuovi),2 smoke Python e client HTTP emulato PASS; API JUnit zero failure/error/skip, exit0/shutdown pulito. Script44 di OPS-02 riutilizzati invariati. Scanner sorgenti0/diff pulito. Nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.


## OPS-06 — isolamento provider disabilitati e simulati — 2026-11-12

User story autorizzata dal proprietario in chat. Verifiche locali soltanto;
nessun cambio configurazione cloud o provider reale.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops06_sender_offline_matrix`: test di14 operazioni sync/service con policy Sender disabilitata reale | medium | Conclusa:14 passati, spy trasporto mai raggiunto; diff letto/accettato da Sol. Nessuna modifica applicativa delegata. |
| Codex / gpt-6.1-sol | `ops06_final_review`: unica review finale isolamento provider e override gender disabilitato | high | Conclusa senza rilievi; accettata dal coordinatore. Evidenze1257 unitari,358 API,14 Sender focalizzati e2 smoke Python+client HTTP emulato PASS; API JUnit zero failure/error/skip, exit0/shutdown pulito, scanner sorgenti0/diff pulito. Nessun rerun del reviewer. Script44 invariati riutilizzati; nessun deploy/cloud/provider reale/CI remota. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.


## OPS-08 — pulizia conservativa token scanner — 2026-11-12

Proseguimento sviluppo richiesto dal proprietario. Verifiche e cancellazioni
solo nell'emulatore dedicato; nessuna pulizia cloud o modifica schedule.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops08_token_cleanup_tests`: matrice soglia7 giorni e timestamp con client in memoria | medium | Conclusa:10 verdi e6 RED su timestamp malformati. Sol ha corretto il nome campo fixture in is_active e aggiunto il caso campo assente (17 casi finali); diff accettato. Nessuna modifica applicativa delegata. |
| Codex / gpt-6.1-sol | `ops08_final_review`: unica review finale soglia token, cancellazione condizionale e storico scansioni | high | Conclusa senza rilievi, accettata dal coordinatore. Verificati1274 unitari,364 API (6 nuovi),2 smoke Python e client HTTP emulato PASS; API JUnit zero failure/error/skip, runner exit0/shutdown pulito, source scanner0/diff pulito. Nessun rerun reviewer;44 script invariati riutilizzati. Nessuna pulizia cloud/deploy/CI remota. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.


## OPS-09 — export/import sintetico ripetibile e ripresa — 2026-11-12

Proseguimento sviluppo autorizzato dal proprietario; solo file privati
sintetici ed emulatore dedicato, nessuna scrittura cloud.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops09_offline_resume_tests`: test byte ripetibili, export interrotto/temp residui e messaggi CLI | medium | Conclusa:3 verdi e3 RED (due temp residui, avviso import parziale). Diff letto e accettato da Sol; correzioni production al coordinatore. Nessuna modifica applicativa delegata. |
| Codex / gpt-6.1-sol | `ops09_final_review`: unica review finale export privato, ripresa import e messaggi redatti | high | Conclusa senza rilievi; accettata dal coordinatore.50 test script e369 scenari emulatore passati, API JUnit zero failure/error/skip, runner exit0/shutdown pulito, scanner sorgenti0/diff pulito. Backend1274 e smoke OPS-08 riutilizzati invariati, nessun rerun reviewer. Nessuna scrittura cloud/provider/account/deploy/CI remota. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.


## OPS-10 — liste applicative sul dataset completo — 2026-11-12

Proseguimento sviluppo autorizzato; scope annunciato: completezza liste API
e ricerca/filtri/ordinamento/paginazione già disponibili nell'app, solo locale.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `ops10_bulk_read_contracts`: confronto liste API con export completo4000 soci/50 eventi | medium | Conclusa:1 scenario completo passato (4000 soci,50 eventi,7076 acquisti,21701 partecipanti), identità/conteggi e snapshot invariato; diff/evidenze letti e accettati da Sol. Nessuna modifica applicativa delegata. |

| Codex / gpt-6.1-sol | `ops10_final_review`: review del contratto liste sul corpus completo e limiti evidenze UI | high | Conclusa con1 rilievo sul test: confronto aggregato acquisti/evento non rileva scambi fra ID. Accettato dal coordinatore; sostituito con mappa per singolo acquisto. Suite370 API passata in88.19s; dopo il rilievo, scenario aggiornato passato in41.02s (369 deselected). Entrambi JUnit zero failure/error/skip e runner exit0/shutdown pulito. UI parziale:40 pagine soci/4000 unici A-Z, conteggi2025/2026; restanti filtri e altre liste UI aperti dopo indisponibilità controllo browser. Server locali riavviati su richiesta owner; nessuna modifica applicativa/cloud/provider reale. |

Dispatch effettivi:1 Luna,1 review Sol. Token/costi non disponibili.

Chiusura OPS-10,2026-11-13: nessun ulteriore dispatch. Coordinatore: profilo1985–2008 corretto inline;50 test strumenti e scenario completo aggiornato1PASS/369deselected in40.69s. UI agent:3854ordinari/39pagine e146omaggi/6pagine; limiti proiezioni visibili documentati. Verificati53749documenti+2impostazioni invariati dopo le prove agent. Acquisti chiusi con risposta owner «tutto passa» sul blocco ricerca/evento/status/date/ordinamento; evidenza owner-reported, non verifica indipendente. Scope OPS-10 completato; nessun nuovo difetto frontend dimostrato, nessuna ulteriore review delegata per documentazione, nessun push/cloud/provider/CI remota. Dispatch complessivi invariati:1 Luna,1 Sol high; token/costi non disponibili.


## Segreti e preparazione deploy automatici — 2026-11-13

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `deployment_env_inventory`: inventario dei soli nomi/consumatori env tracciati; proprietà limitata a ENVIRONMENT_RESOURCE_CATALOG.md | low | Conclusa e accettata da Sol dopo lettura del diff, controllo link Markdown e diff check. Correzione Sol: ADC WIF effimero ammesso per discovery cloud; nessun env ignorato o valore segreto letto. |
| Codex / gpt-6.1-sol | `deployment_final_review`: unica review indipendente runtime, binding e pipeline WIF/rollback | high | Conclusa con4 rilievi accettati e corretti da Sol: .env.example tracciati, binding PayPal recovery, binding mail capture/rinnovo, snapshot stamp/secret version dalle revisioni attive. Regressioni finali passate;1297 unitari,87 strumenti,48 frontend,lint/build e smoke completo2Python+clientHTTP PASS. API370/Auth57 emulati precedenti riutilizzati per profili fake invariati; actionlint/Firebase/contratti/scanner0/diff pulito. Nessun secondo dispatch, cloud o CI attestato. |

Dispatch effettivi del blocco:1 Luna,1 review Sol high. Token/costi non disponibili.


## Q-04 — incassi online confermati — 2026-11-13

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `stats_q04_final_review`: review indipendente del filtro condiviso e dei conteggi nei tre servizi, regressioni e manifest sintetico | high | Conclusa senza rilievi P1/P2, accettata dal coordinatore. Caso null-status emerso dopo nella suite API: mapper corretto da Sol con regressione RED→GREEN; suite finali1337 unitari/87strumenti/384API PASS,JUnit0failure/error/skip,runnerexit0/shutdownpulito.26RED iniziali del filtro e1RED dell’oracolo generatore; scanner0/Firebase/contratti/diff puliti. Nessun secondo dispatch o intervento cloud. |

Dispatch effettivi:0 Luna,1 Sol high. Implementazione piccola ma relativa a
metriche economiche: gestita dal coordinatore Sol. Token/costi non disponibili.


## Q-04 — ricevuti manuali e UI — 2026-11-13

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `manual_receipts_ui`: display di manuali/totale e filtro confermati secondo contratto fornito, solo6filefrontend | medium | Conclusa e accettata da Sol dopo lettura diff:2 test NodeGREEN dopoRED modulo assente; lint0errori/53warning esistenti, diff check pulito. Nessun calcolo monetario o backend delegato. |
| Codex / gpt-6.1-sol | `manual_receipts_final_review`: regole ricevuti, doppioni, API/snapshot/UI e compatibilità | high | Conclusa con1P2 accettato/corretto da Sol: normalizzazione metodi persistiti prima del decoderEnum.4RED poi6casi modelloGREEN e4API extra;1372unitari/87strumenti/50frontend e392API in99.74s PASS,JUnit0failure/error/skip,runnerexit0/shutdownpulito. Lint0errori/53warning esistenti,buildfixture/Firebase/contratti/scanner0/diff puliti. Nessuna seconda review o mutazione cloud; browser non verificato. |

Dispatch effettivi:1 Luna,1 review Sol high. Token/costi non disponibili.


Follow-up Q-04 su richiesta owner: rimosso il supporto appena aggiunto ai
metodi non canonici. Nessun nuovo dispatch; coordinatore Sol inline per
rimozione circoscritta.8RED prima,1381unitari/392API PASS in99.67s,JUnit
0failure/error/skip,exit0/shutdownpulito,scanner0/diff pulito. Il criterio
owner supera il precedente requisito della review sulle varianti legacy.
Nessuna nuova review indipendente, cloud o migrazione.


## Q-06/Q-07/Q-08 — inventario e regole, 15 novembre 2026

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6-luna | `q06_age_inventory`: inventario meccanico dei calcoli età e chiamanti, sola lettura | low | Fallito prima della consegna per limite di utilizzo segnalato dall'host. Nessun risultato accettato o file modificato. Escalation al coordinatore Sol, che ha eseguito l'inventario inline; nessun retry o cambio modello. |

Dispatch effettivi finora:1 Luna fallita,0 review Sol delegate. I conteggi
indicano incarichi, non token/costi; telemetria non disponibile.

Checkpoint coordinatore Sol:Q-06 implementato inline dopo inventario;4RED
iniziali,1399 unitari e399 API in100.29s PASS,JUnit0failure/error/skip,
runnerexit0/shutdownpulito,scanner0/diff pulito. Review finale dell'intero
blocco ancora pendente alle scelte Q-07/Q-08; nessuna review attestata.


## Q-07/Q-08 — ripresa e review del blocco, 15 novembre 2026

Coordinatore inline: Q-08 iscrizioni multiple/unico scan e sincronizzazione
transazionale dei flag; Q-07 blocco storico e cascata dei soli dati gratuiti
approvati dall'owner in questa sessione. Nessun nuovo dispatch Luna.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `q06_q08_final_review`: unica review Q-06 e cancellazioni Q-07/ingressi Q-08, sola lettura | high | Conclusa: 2 P2 accettati e corretti da Sol inline (attended_events concorrente e snapshot/indice post-delete). 4 regressioni RED poi GREEN; finali 1399 unitari e449 API in108.89s PASS, JUnit0 failure/error/skip, runnerexit0/shutdown pulito. Nessuna seconda review o mutazione cloud. |

Dispatch effettivi di questa ripresa:0 Luna,1 Sol high. Token/costi non disponibili.


## Q-08 nominativa — 15 novembre 2026

Owner cambia la regola Q-08: una sola iscrizione socio/evento; gli eventi
non associativi senza tessera e le integrazioni Eventbrite/Xceed verranno
dopo la ristrutturazione backend e frontend. Coordinatore Sol inline per
confini pagamento/concorrenza; nessuna implementazione provider futura.

| Piattaforma / modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| Codex / gpt-6.1-sol | `q08_unique_final_review`: review unica vincolo nominativo, hold identità, admin e recovery | high | Conclusa con1P1 accettato e corretto inline: riservare anche identità dei soci scaduti e ricontrollarle prima di capture.2RED review poi19API GREEN; finali1399unitari/466API in109.36s PASS, JUnit0failure/error/skip, runnerexit0/shutdown pulito.87strumenti/50frontend PASS,lint0errori/53warning esistenti,scanner0/Firebase/130export/diff puliti. Nessuna seconda review o mutazione cloud. |

Dispatch effettivi follow-up:0Luna,1Sol high. Token/costi non disponibili.


## Q-07 integrità soci/partecipanti — 15 novembre 2026

| Modello richiesto | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6-luna | q07_participant_ui: blocco identità/associazione form admin e filtro payload; un follow-up per email facoltativa e testo | medium | Accettato da Sol dopo revisione del diff. Lint finale 0 errori/53 warning esistenti, 50 frontend e build fixture Node20 PASS. |
| gpt-6.1-sol | q07_final_review: unica review indipendente del blocco Q-07 | high | Conclusa: 7 rilievi accettati (checkout concorrente, delete socio, versione location, contatti null, scan legacy, rinnovo manuale, coupon concorrenti). Correzioni raggruppate con regressioni RED/GREEN; 503 API emulati e 1399 unitari PASS. Nessuna seconda review. |

Dispatch: 1 task Luna con 1 follow-up, 1 review Sol high. Coordinamento e
integrità/pagamenti/concorrenza Sol inline. Token/costi non disponibili.

Verifica finale: 37 scenari Q-07 nel totale 503 API, 1399 unitari,
87 strumenti e 50 frontend PASS; build fixture con Node20 PASS;
contratti126riferimenti/130export/0errori; lint0errori/53warning esistenti.
Le regressioni della review coprono tutti i sette rilievi; ulteriori prove
proteggono contatti canonici prima del provider e schede socio immutate
prima dell'incasso. Nessuna seconda review. Provider reali e CI non verificati.

Auth finale:57 scenari con token reali degli emulatori PASS, JUnit0failure/error/skip.

## Q-05 ingressi e finestre — 15 novembre 2026

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6-luna | `q05_attendance_ui`: default orari evento e contatori canonici UI | medium | Concluso; ESLint senza errori, 50 test config passati; riletto da Sol |
| gpt-6.1-sol | `q05_final_review`: review indipendente | high | Fallita: limite di utilizzo Codex raggiunto, nessun rilievo prodotto |
| Claude Sonnet | review indipendente sostitutiva, sola lettura | high | Conclusa per decisione del proprietario (AGENTS.md aggiornato): 0 Critical, 3 Important, Minor. Corretti cambio d'ora in UTC, avviso anomalie nel check-in, test unit senza emulatore; scan scelto come unica prova di ingresso |

Verifica finale: 1412 test unit e 519 API con emulatore passati, 50 test config
frontend, ESLint senza errori. Nessuna seconda review. 1 incarico Luna, 1 review
Sonnet; inoltre 1 dispatch review Codex Sol high fallito senza risultato.
Token e costi non disponibili. Alla chiusura locale la CI remota non era
verificata. Riscontro del18novembre2026: [run43745926507](https://github.com/Vittorix99/mcp-website/actions/runs/43745926507)
concluso success sullo SHA remoto Q-05 `9374efb`; non copre i commit locali
successivi. Nessuna suite applicativa rieseguita per la riconciliazione.


## Prerequisito cloud — dipendenze compatibili, 15 novembre 2026

Coordinatore Sol inline per analisi di sicurezza e lockfile. Nessun task Luna:
vincoli transitivi e contratti deployment richiedono valutazione Sol.

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6.1-sol | precloud_dependencies_review: unica review indipendente del lockfile, compatibilità e documentazione residui | high | Conclusa senza rilievi correggibili; accettata da Sol. Risoluzione/riferimenti nativi Linux coerenti, audit e log verificati; installazione/esecuzione Linux e CI remota non provate. |

Conteggio dispatch effettivi:0task Luna,1review Sol high conclusa e accettata.
Token/costi non disponibili. Nessuna modifica cloud/provider/credenziali.


## Prerequisito cloud — Firebase Admin13 e tar7, 15 novembre 2026

Owner approva migrazione Admin11.11.1→13.10.0 e override tar7.5.21 limitato
alla CLI14.26.0, con verifica di continuità. Coordinatore Sol mantiene
ownership di package.json/lockfile, migrazione e analisi di sicurezza.

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6-luna | firebase_packaging_contract: un test reale archiveDirectory della CLI, list/extract Unicode/nested ed esclusione .env sintetico | medium | Consegnato un solo file; baseline1test PASS, riletto e accettato da Sol. Dopo migrazione il test passa nella suite frontend51/51. Nessuna modifica dipendenze/documenti delegata. |
| gpt-6-luna | scheduled_trigger_contracts: tre scenari dei corpi scheduler su Firestore dedicato | medium | Consegnato un file, py_compile PASS. Sol corregge l'aspettativa del replay queued (timestamp kick possono cambiare); 3 scenari focalizzati PASS su Firestore dedicato, accettati da Sol. |
| gpt-6.1-sol | admin_tar_final_review: unica review indipendente del blocco Admin/tar, smoke trigger e correzione proxy locale | high | Conclusa senza rilievi; accettata da Sol.1413unitari/87strumenti/52frontend/522API/57Auth e smoke automatici PASS; limiti Linux/CI/cloud/scheduler reale conservati. |

Dispatch effettivi:2task Luna accettati,1review Sol high conclusa e accettata.
Token/costi non disponibili; nessuna attività cloud/provider/credenziali.


## Piano bootstrap/IAM staging — 16 novembre 2026

Coordinamento Sol inline: inventario owner,verifica codice CLI/pipeline e fonti
primarie Google; nessun codice applicativo o risorsa cloud modificato. Piano
aggiornato nel documento operativo esistente,non creato un report duplicato.

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6.1-sol | cloud_bootstrap_plan_review: review indipendente della proposta4identità/IAM/WIF e sequenza prima baseline/dati | high | Review conclusa:2P1 (bootstrap auth owner/WIF,IAM implicito CLI) e1P2 (storage.buckets.get deploy) accettati da Sol e corretti nel piano. Nessuna implementazione o prova cloud. |

Dispatch effettivi:0incarichi Luna,1review Sol high. Nessun secondo dispatch;
token/costi non disponibili.


## Blocco A bootstrap staging — 16 novembre 2026

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6-luna | bootstrap_build_tests: test converter CLI reale per account build Python/SSR,un solo file assegnato | medium | Consegnato; Sol corregge percorso import e aspettativa mail runtime,esegue RED→GREEN suNode20 e accetta. Test finale integrato nei68 frontend/config. |
| gpt-6.1-sol | bootstrap_a_final_review: unica review indipendente bootstrap OAuth/WIF,IAM,source,selector e confini CLI | high | Conclusa:3P1+1P2 accettati e corretti da Sol in un passaggio con regressioni RED→GREEN. SDK OAuth/Fabricator reali con transport inerti; inventario warning/exit0 e retention verificati offline. Nessuna seconda review. |

Dispatch effettivi:1incarico Luna corretto/accettato,1review Sol high conclusa.
Verifica coordinatore:1413unitari/522API/57Auth/103strumenti/68frontendconfig
PASS;build e fullsmokeisolato API/8trigger PASS;lint0errori/53warningpreesistenti.
Nessuna autenticazione cloud reale,provisioning,deploy,push o merge main.
Token/costi indisponibili; conteggi task non rappresentano risparmi misurati.


## Compatibilità service agent Functions —16 novembre 2026

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6.1-sol | functions_agent_role_review: review indipendente di cli-guards.cjs e regressioni,compatibilità ruoli Functions attuale/legacy | high | Nessun P1/P2;8test Node20 mirati verificati indipendentemente. Accettata dal coordinatore;70config/103strumenti e replayofflinepolicyHTTP0scritture PASS. Nessuna chiamata cloud o modifica file del reviewer. |

Dispatch effettivi:0Luna,1reviewSolhigh;patch minima eseguita inline.
Nessuna stima token/costi. Editor default lasciati invariati come richiesto.


## Primo lotto IAM staging —16 novembre 2026

| Modello | Incarico | Effort | Stato ed evidenza |
|---|---|---|---|
| gpt-6.1-sol | staging_iam_lot_review: verifica preventiva piano5customrole/17grant e22comandi CLI,snapshot e condizioneFirestore | high | NessunP1/P2;scope ehash piano verificati,dryrun esatto e semanticaSDKcondition=None confermati. Accettata prima di applicare. Coordinatore applica22operazioni e verifica indipendentemente6policy+5role:17aggiunteesatte,0rimozioni/inattese. Reviewer nessuna chiamata cloud o modifica. |

Dispatch effettivi:0Luna,1reviewSolhigh. Operazioni cloud eseguite dal
coordinatore su richiesta owner;nessuna stima token/costi disponibile.


## 2026-11-16 — Staging provider profile and scoped secret provisioning

- Dispatch: staging_provider_profile_review; model gpt-6.1-sol; reasoning high; fresh context; read-only review of release/runtime/workflow/tests plus private provisioning plan/script.
- Result: one P2, unexpected initial direct secret grants could survive delta-only verification. Sol accepted finding, reproduced RED with fake cloud, fixed to require empty initial and exact final direct grants; GREEN5private provisioning tests. No second review needed for the covered fix.
- Verification:1415backend unit tests;112tooling tests plus5private provisioning tests;70frontend/config tests PASS with Node20. Initial bootstrap selector check failed under host Node; corrected to required Node20 and complete tooling suite passed. Reviewer independently passed101focused checks.
- Dispatch count:1Sol review task,0Luna tasks. No host token/cost telemetry available. Cloud result:4empty secret containers,8exact resource grants,0versions; second independent readback PASS and project IAM unchanged since registry. Details CREDENTIAL_TRANSITION3h.


## 2026-11-17 — Staging WIF activation and Firebase public variables

- Dispatch: staging_wif_activation_review; gpt-6.1-sol, reasoning high, fresh context, read-only review before provisioning. Scope: exact restricted OIDC provider, one resource-level SA grant, two public Firebase Environment variables; no deploy/production/token payloads.
- Result: Sol accepted one P2: optimized Python could remove assert safeguards. Explicit non-assert entry guard added; RED/GREEN with python -O and external-call sentinels confirms rejection before any cloud/GitHub call. No other P1/P2.
- Verification: actual-condition equality checks1positive/14negative PASS; reviewer stubbed normal path exactly5mutations and broadened provider stops before grant. Full public configuration/runtime policy offline PASS with synthetic SHA. Live metadata readback PASS: ACTIVE restricted pool/provider, exact one SA grant, project IAM unchanged and14public GitHubvariables. Initial post-create readback incomplete; independently verified exact resources before resuming only3remaining mutations. Signed-token/STS proof pending; details CREDENTIAL_TRANSITION section4.
- Dispatch count:1Sol review task,0Luna tasks. Host token/cost telemetry unavailable.

## 2026-11-17 — Auth email-link and upload bucket prerequisites

- Dispatch: auth_upload_prerequisite_review; gpt-6.1-sol, reasoning high, fresh context, read-only review before Auth/IAM mutations. Scope: one masked Auth field and one bucket-only build viewer grant; no deploy, data, mail or production.
- Result: Sol accepted1P2 evidence gap and captured both original bucket IAM policies before grant. Same review followed up after live Auth false was omitted by ProtoJSON: verifier now normalizes only that absent field; reviewer accepted with no additional P1/P2. No PATCH retry or rollback.
- Verification:7offline Auth checks PASS under normal Python and python -O, including RED/GREEN omitted-false regression. Independent final readback9checks PASS: exact Auth delta, one upload-bucket grant, unchanged project/both original bucket IAM, zero Functions/Hosting releases/regional+global builds, exact3bucket inventory. Single generateUploadUrl created upload bucket; signed URL discarded and no source uploaded. Source bucket remains absent and bootstrap readiness is false; billing API disabled, no API mutation.
- Dispatch count:1Sol review task,0Luna tasks. Host token/cost telemetry unavailable.

## 2026-11-17 — Precreated staging source bucket

- Dispatch: source_bucket_prerequisite_review; gpt-6.1-sol, reasoning high, fresh context, read-only review before two source-bucket mutations. Scope: one regional private bucket at documented Functions source name and one bucket-only build viewer grant.
- Result: review accepted without P1/P2. Creation stopped before grant on actual additional project-only legacyObjectOwner/Reader defaults; Sol corrected the narrow default whitelist with RED/GREEN regression, preserved all defaults, and obtained targeted acceptance from the same reviewer for the helper and grant-only resume protocol. No creation retry or rollback.
- Verification:10offline provisioning checks PASS normally and with python -O; reviewer independently confirms actual4binding/6edge defaults and tests. One bucket creation plus one etag-protected source-bucket viewer grant. Independent live readback12checks PASS: exact source identity/protections/empty state/IAM delta, unchanged project and3existing bucket policies, exact4bucket inventory, zero Functions/Hosting releases/regional+global builds. Actual Functions reuse remains unproven until separately authorized bootstrap.
- Dispatch count:1Sol review task,0Luna tasks. Host token/cost telemetry unavailable.


## 2026-11-20 — Firestore staging cleanup plan

- Dispatch: firestore_cleanup_plan_review; gpt-6.1-sol, reasoning high, fresh context; read-only review of section4d and sanitized dependency evidence. No cloud calls or edits authorized to reviewer.
- Result: one P1 accepted and corrected in the plan: require positive client-channel control, exact deny-all release readback, at least10min propagation wait and non-mutating client denial probe before export. Also require terminal bulk-delete before any approved recovery import. Sol accepted the scoped plan after these fixes; this is plan review, not execution validation.
- Verification: clean git diff check; live read-only preflight confirms zero staging Functions/Run/Firestore operations, existing Firestore service-agent role and proposed recovery bucket404. No cleanup/cloud mutation executed at plan checkpoint.
- Owner subsequently approved full plan and confirmed no manual writers. Same review task continued on actual local execution helper: two P2s accepted (explicit pre-delete export-failure Rules rollback, and preservation checks before reopening clients). RED2/GREEN regressions plus nested orphan-document coverage:10tests PASS normal/-O. Bucket/freeze verified, export SUCCESSFUL4672docs. Same review continued on rejected empty-filter bulk request (HTTP400; audit confirms no delete job): accepted explicit21group correction in same owner-approved scope, immutable original attempt, fresh freeze/backup/operations gates and downstream corrected-operation references. RED3/GREEN13 normal/-O. Corrected delete SUCCESSFUL4672/4672, recursive zero-document check,4bucket/DB/index preservation verified before exact Rules restoration. Independent final readback confirms0rootcollections, exact original Rules plus client404, unchanged33-object backup and both operations SUCCESSFUL4672/4672. No Auth/production writes.
- Dispatch count:1Sol review task with continuation,0Luna tasks. Host token/cost telemetry unavailable.


## 2026-11-20 — Bootstrap Hosting quota project

- Dispatch: bootstrap_hosting_quota_review; gpt-6.1-sol, reasoning high, fresh context; read-only focused review of shared Hosting quota header and four stage/prod GET/POST regressions.
- Result: no P1/P2; accepted by coordinator. Reviewer independently passed53deployment tests; coordinator RED4/GREEN116tooling with Node20 and live read-only staging inventory PASS. No bootstrap or production request executed; unchanged serverless instance settings.
- Dispatch count:1Sol review task,0Luna tasks. Host token/cost telemetry unavailable.


## 2026-11-20 — Partial bootstrap quota recovery plan

- Dispatch: bootstrap_quota_recovery_review; gpt-6.1-sol, reasoning high, fresh context; read-only review of section4f and sanitized partial-deployment evidence.
- Result:1P1 and2P2 accepted and corrected in plan: admit one target end-to-end (serial executor alone does not fail-first), explicit original Functions/Run operation quiescence plus exclusive journal, separately pinned recovery helper and clean4834 application source. Helper implementation/tests/code review still required before any recovery mutation.
- Evidence: main CI44808047460 SUCCESS on4834cb15. Initial buildSUCCESS; first bootstrap exited1 naturally from Run write quota60/min.53ACTIVE+77FAILED,0missing; all53active stamps/accounts/invokers verified,2appbuckets unchanged,Firestoreempty,Hosting0releases. No fullretry,rollback or manual cloud deletion; no signal sent.
- Dispatch count:1Sol review task,0Luna tasks. Host token/cost telemetry unavailable.


### 2026-11-21 — Continuazione della stessa review di recupero

- Stesso incarico `bootstrap_quota_recovery_review`, Sol 6.1 high: review del helper operativo privato e del driver, senza nuove deleghe di implementazione.
- Prima review del codice: 2 P1 e 3 P2 accettati dal coordinatore; corretti stop globale su HTTP/stream e code Hosting, perimetro della singola versione/pubblicazione, configurazione generata fissata, contratto health esatto e header quota escluso dagli upload firmati.
- Coordinatore e revisore: 54 test offline Node20 passati, inclusi vincoli sul tag della sola nuova revisione SSR; sintassi Node e compilazione Python3.11 passate. Riesame concluso: nessun P1/P2 residuo; ulteriore controllo di provenienza prima delle scritture IAM aggiunto con regressione zero-fetch. Helper e driver congelati tramite SHA256 in ricevuta privata; nessuna scrittura di recupero ancora eseguita.
- Conteggio invariato: 1 incarico Sol di review per il blocco recupero, 0 Luna. Token/costi non disponibili.


## 2026-11-26 — Selective staging releases and rollback proof

- Dispatch: `selective_release_review`; `gpt-6.1-sol`, reasoning high, fresh context, read-only review of the combined loader, manual staging proof gate, site identity change and operational sequence. No cloud calls or mutations authorized to reviewer.
- Result: no actionable P1/P2; coordinator accepted. Reviewer identified the loader topology assumption; docstring and runbook now explicitly limit it to the already-executed one-time import. No loader rerun is authorized in this block.
- Verification: RED observed for manual staging proof with baseline false. Coordinator: 173 scripts tests and 78 website config tests PASS with Python3.11/Node22; 13 focused gate checks also PASS under python -O. Reviewer independently: 173 scripts tests PASS; backend source unchanged, diff check clean. Initial broader failures were missing dependencies/default Node25, resolved with pinned dependencies and Node22. No build or cloud proof performed; full CI belongs to owner.
- Dispatch count: 1 Sol review task, 0 Luna tasks (tiny edits handled inline). Host token/cost telemetry unavailable.

### Continuazione — correzione del profilo HTTP-only staging

- Stesso incarico `selective_release_review`, `gpt-6.1-sol` high, riattivato sul branch `fix/staging-http-release-profile` dopo la run reale `45780635762`: CI e piano site-only riusciti, snapshot fallito prima del deploy per attesa errata di 141 funzioni contro le 130 HTTP approvate. Deploy e upload snapshot saltati; health live invariati; rimossi i due flag temporanei, baseline falsa.
- Correzione: inventario staging dalla discovery SDK offline del bootstrap, selettori HTTP verificati con la CLI reale, guard OIDC solo aggiornamenti HTTP/SSR, rifiuto di nuove funzioni/cancellazioni/trigger/scheduler/scritture IAM segreti. Produzione conserva discovery e selettore completi. Inventario verificato prima delle revisioni per fermarsi presto su differenze.
- Review: accettati e corretti 2 P2 sulla retention: verifica prima degli aggiornamenti e rifiuto di DELETE attivo anche con label opt-out. Riesame finale senza P1/P2 residui; coordinatore accetta.
- Evidenze: RED/GREEN inventario reale 130/141, selezione CLI e rifiuto creazioni, inventario mancante/aggiuntivo e anticipo dei controlli, entrambe le regressioni retention. Coordinatore e revisore: 177 test Python e 81 test configurazione sito PASS; diff check pulito, sorgente backend applicativo invariato. CI completa della correzione ancora da eseguire. Nessuna nuova azione cloud in questa correzione.
- Conteggio invariato: 1 incarico Sol di review per il blocco, 0 Luna. Token/costi non disponibili.

- Verifica CI della PR #29: run `45787689346` fallita soltanto nel nuovo test di discovery produzione (176 passati). Riproduzione offline con `google.auth.default` intercettata conferma richiesta ADC; localmente il test poteva usare ADC presenti. Rimossa la nuova discovery cloud dal test offline: resta la prova SDK staging socket-blocked e la prova CLI della selezione completa produzione. Nessun codice runtime modificato. Suite tooling locale dopo la correzione: 176 PASS; CI da ripetere. Correzione minuta del test gestita inline, nessun nuovo dispatch.


## 2026-11-26 — Troubleshooting del rilascio site-only

- Dispatch: `rollback_root_cause`; `gpt-6.1-sol`, reasoning high, fresh context, sola lettura su rollback, snapshot reale e CLI fissato. Stesso incarico riattivato per review delle diagnostiche; nessuna delega di implementazione.
- Evidenze: run `45829126698`, CI e snapshot riusciti, deploy Hosting fallito e rollback segnalato incompleto. Coordinatore: confronto read-only conferma 131 funzioni ACTIVE, tutti i traffici e Hosting/health uguali allo snapshot; nessuna build nuova. Flag temporanei rimossi, baseline falsa. Lettura IAM e sorgente auth fissata non dimostra un ruolo mancante o una scadenza del token. Causa storica non recuperabile dai log conservati.
- Investigatore: snapshot/topologia e sintassi SDK573 validi offline; 26 test mirati passati. Riprodotta la perdita di informazioni: errori figli diversi producevano lo stesso messaggio generico.
- Correzione diagnostica: metadati allowlist senza output/errori SDK grezzi, separazione dei due errori e avanzamento rollback; `verify` esteso a sonda WIF/Firebase/Hosting/permessi senza deploy né scritture applicative.
- Review: accettato e corretto 1 P2: il catch esterno non vede gli errori asincroni catturati internamente da Firebase. Collegato il reporter al vero `client.errorOut`, preservando il gestore originale; regressione con Command.register reale RED/GREEN. Riesame senza P1/P2 residui, accettato dal coordinatore.
- Verifica: coordinatore 182 test Python tooling e 84 test configurazione sito PASS; reviewer 105 test release Python e 9 test Node boundary PASS, log completo Python182 confermato, diff check pulito. Nessuna modifica al backend applicativo, nessun nuovo deploy/rollback/IAM change. CI della diagnostica ancora da eseguire.
- Conteggio: 1 incarico Sol di indagine/review per questo blocco, 0 Luna; conteggi di task, non misure di costo. Token/costi host non disponibili.

### Continuazione — sonda WIF e precheck account dichiarati

- PR #30 unita in `9a86753`; CI e sonda read-only `45872874707` riuscite. Firebase auth, lettura Hosting, permessi progetto e actAs sui tre account dedicati verificati con la vera WIF; nessun deploy/rollback. Build locale release senza credenziali cloud riuscita. Nuova prova site-only strumentata `45875197319` autorizzata dall'owner e in corso; la causa storica resta aperta.
- Stesso incarico Sol high `rollback_root_cause`: riprodotto offline il controllo errato del CLI sull'account Appspot durante un deploy backend esplicito, anche con identità personalizzate. Corretto il solo hook: progetto verificato, actAs sugli account dedicati, risultato strettamente true, errori propagati e ripristino del metodo originale. Nessun grant IAM.
- Review accettata senza P1/P2; revisore 2 test staging/produzione PASS. Coordinatore: 184 test tooling Python e 84 Node PASS; RED sul target Appspot, GREEN per ciascun account con diniego/risposta mancante/stringa true, errore API, progetto errato senza richieste e restore. I test restano in scripts/tests per non cambiare l'identità sito; sorgenti applicativi invariati. Conteggio incarichi invariato.

### Continuazione — Hosting 403 e rollback Hosting 400

- Run strumentata `45875197319`: CI e snapshot riusciti; deploy Hosting SDK403; rollback completa 131 update-traffic poi fallisce sul POST Hosting con HTTP400. Confronto indipendente traffico/Hosting uguale allo snapshot; rimossi i due flag temporanei, baseline falsa. Nessun nuovo grant IAM.
- Stesso Sol high: contratto path/query/body corretto; versione snapshot FINALIZED. Repo primaria Firebase #10730 e CLI fissato hosting-clone evitano di pubblicare la versione già attiva. Correzione idempotente più readback Hosting, senza mascherare HTTP400; casi changed/already-active/post400/drift/SITE_DISABLE verificati RED/GREEN.
- Doc ufficiale Hosting richiede API Keys Viewer; ruolo/getKeyString assenti nei grant letti. Estesa sonda read-only con test di quel permesso e GET delle configurazioni SDK web/admin, solo booleani/metadati consentiti in output. Nessun valore delle configurazioni SDK viene stampato. Grant eventuale ancora soggetto al consenso owner.
- Review del blocco combinato accettata senza rilievi residui. Ritirato un P2 di perimetro dopo chiarimento: il site-only è ancora da completare, quindi la nuova identità sito è prevista in questa riparazione; il futuro backend-only rimane separato. Verifiche finali del blocco: 189 Python e 84 Node PASS, inclusa regressione di redazione/getKeyString; diff check pulito. Nessun nuovo incarico/modello; conteggio invariato, telemetria token/costi indisponibile.

### 28/11/2026 — snapshot per componente, controlli post-rilascio, audit dati produzione

- Lavoro del coordinatore (modello dell'host, non selezionabile dal progetto): PR #47 snapshot per componente, #48 script di
  riconciliazione (dry run di default), #49/#50 controlli post-rilascio. Verifica: 224 test tooling (1 richiede Node 22), 9 test
  backend nuovi, CI verde su ogni testa unita, run staging `46102536037` riuscito con 13/13 controlli pubblici.
- Sotto agenti generici (modello predefinito del tool, nessun modello scelto): 1 review indipendente di PR #47 (2 rilievi,
  corretti), 2 audit di sola lettura sul database di produzione, 1 verifica di sola lettura su tre voci. Esiti accettati dopo
  verifica incrociata; un controllo del coordinatore sul campo dei codici sconto era errato ed è stato corretto. Conteggio: 4
  task delegati; nessun dato di token o costo disponibile dalla telemetria dell'host.
- Nessuna scrittura su produzione. Produzione non configurata per il rilascio OIDC: prerequisiti in `RELEASE_FLOW.md`.

## 29/11/2026 — WS5, avvio per singola funzione

- Coordinatore (modello dell'host): implementazione.
- Sonnet, effort high: 1 review indipendente in sola lettura. Esito accettato: nessun difetto sui percorsi di pagamento,
  trigger e job; corretti l'inventario dei contratti (endpoint omessi se esportati fuori dalla tabella) e aggiunti i due
  test mancanti (funzioni distribuibili, generazione reale dei PDF). Task delegati: 1; token e costi non disponibili.

## 30/11/2026 — accesso ai file delle tessere e rimozione del PDF

- Delega a Claude Sonnet 5.5, effort high: pubblicare le regole Storage in produzione e aprire la PR unica verso `main`
  (senza merge). Approvazione owner per entrambi i passi.
- Regole Storage pubblicate a mano in produzione il 30/11/2026 08:50:45 UTC, solo il release Storage: ruleset
  `a93526e8-6f5a-46e7-a840-d9a2a780e762`; precedente, per il rollback, `1e3d7a1b-8c28-4969-bc8b-d03321694146`.
  Staging invariato.
- Verifica: simulatore regole prima 37/39 (get e list tessere permessi a un utente autenticato non admin), nuove regole e
  poi pubblicate 39/39; sorgente pubblicato uguale al file. Letture anonime da 1 byte: tessere 403; `events/`, `foto/` e
  `logos/` 206.
- Sul branch `fix/card-access-and-cleanup`: `scripts/test-unit.sh` 1455 PASS, `scripts/tests` 262 PASS, configurazione
  Firebase valida. Test di integrazione non eseguiti; CI della PR in attesa.
- Review indipendente non eseguita. Task delegati: 1; token e costi non disponibili.

## 30/11/2026 — WS3, cruscotto e allarmi

- Delega a Claude Sonnet 5.5, effort high (Claude Code): stato di WS3, definizioni versionate di cruscotto e allarmi,
  script con prova a secco predefinita, istruzioni per l'esportazione dei costi. Solo commit locale.
- Cloud: sole letture (Monitoring, Logging, Cloud Run, Scheduler, BigQuery); nessuna scrittura, `--apply` mai eseguito.
- Modifica applicativa minima: `log_failed_ticket_email` scrive in ERROR, con test.
- Verifica sul branch `feat/ws3-dashboards-alerts`: `scripts/tests` 286 PASS (Node 22), `scripts/test-unit.sh` 1455
  PASS, scanner segreti 0 rilievi. CI non eseguita.
- Review indipendente non eseguita. Task delegati: 1; token e costi non disponibili.

## 30/11/2026 — analisi WS4/WS7 e revisione WS3

- Opus, effort high: 1 analisi in sola lettura di WS4. Accettata come analisi; nessun lavoro WS4 avviato.
- Sonnet 5.5, effort medium: 1 verifica in sola lettura di WS7 (esito: non concluso). Coordinatore ha ricontrollato la
  scadenza degli eventi di staging; accettata.
- Sonnet 5.5, effort high: 1 review indipendente in sola lettura del commit WS3. Esito: PR apribile; corretti prima
  degli allarmi il Wallet non creato, le istruzioni dell'allarme pagamenti, il formato dei log e il test sui due campi;
  i blocchi checkout 409/400 e il tempo massimo dell'invio location sono documentati come non coperti.
- Aggiornamento dati di staging eseguito dal coordinatore. Task delegati: 3; token e costi non disponibili.


## 30/11/2026 — riattivazione delle review PR #74, #76 e #77 (Codex)

- Autorizzazione owner: «riattivali». Gli agenti precedenti non sono disponibili nella nuova sessione; creati due incarichi con contesto nuovo, entrambi `gpt-6.1-sol`, reasoning high, in sola lettura.
- Dispatch `review_pr74`: review indipendente PR #74, head `dda4c4af5d19bd556bb7d763bc37df82961adea4`; pipeline e attivazione dei trigger staging, guard IAM e separazione dalla produzione. Stato: concluso; 1 P2 sul dry run che lascia attraversare generateServiceIdentity. Revisore: 160 test Python e 27 Node PASS; diff check pulito. Coordinatore: percorso reale prepare e preflight riletti, finding accettato; nessun fix eseguito.
- Dispatch `review_pr76_pr77`: review congiunta PR #76 head `2fb55c78177c789162e774d87c04a2a38b5b373b` e PR #77 head `849100df52d69c97d0f723a6469297140041c05e`; invio location a blocchi e PDF biglietto soci. Stato: concluso. PR #76: 1 P2 sul budget che esclude invii/retry e può lasciare il job running al timeout; 12 test PASS e simulazione offline 500 destinatari completata. PR #77: nessun finding, 16 test PASS (1 warning preesistente) e render sintetici WeasyPrint verificati dal revisore. Coordinatore: logica budget/retry riletta e timeout produzione 60 s confermato in sola lettura; accettati finding #76 e verdetto approvabile #77. Nessun fix eseguito.
- Nessuna modifica applicativa, azione cloud, email, merge, deploy o push autorizzata a questi revisori. Esiti accettati dal coordinatore; PR #74/#76 da correggere prima degli usi descritti e del merge; #77 approvabile, non unita. CI/provider reali non verificati dai revisori.
- Conteggio: 2 task Sol di review, 0 task Luna. Token/costi non disponibili dalla telemetria dell'host.

- Verifica separata del coordinatore sul rilascio autorizzato `46441097157`: conclusione GitHub success (staging e production), nessun rollback richiesto. Controlli pubblici post-deploy 13/13 PASS; 142/142 funzioni ACTIVE; SSR 512 MiB; tre Scheduler ENABLED (job annuale con codice -1 e senza esecuzione precedente, non provato). Logo pubblico HTTP200 PNG 620×311. Logging da 15:16:55 UTC: nessun record ERROR/5xx e nessun rifiuto 401/403/429 dei trigger on-/process- nelle query eseguite. Prova B end-to-end non eseguita.


## 30/11/2026 — preparazione del rilascio successivo e correzione dei rilievi

- Richiesta owner: avviare un nuovo workflow con le modifiche e aprire una PR per i difetti/test. Blocco di rilascio preparato: PR #76 (location), #77 (PDF soci), #78 (script chiavi) e nuovo fix consenso. PR #74 resta separata dai merge finché non sono soddisfatti i prerequisiti dell'attivazione staging; nessuna nuova modifica IAM o attivazione trigger autorizzata in questo blocco.
- Incarico `review_pr74` riattivato per implementazione del P2 dry-run, `gpt-6.1-sol` high: scritture cloud/IAM rendono il lavoro inadatto a una delega meccanica. Ownership worktree review-pr74-20261130, sola implementazione/test offline e commit locale. Stato: completato, approvato dalla review finale; agente senza cloud/push/merge/deploy.
- Incarico `review_pr76_pr77` riattivato per implementazione del P2 deadline location, `gpt-6.1-sol` high: timeout, retry e duplicati richiedono analisi del contratto. Ownership worktree review-pr76-20261130, nessuna modifica alla PR #77. Stato: completato, approvato dalla review finale; agente senza cloud/push/merge/deploy.
- Coordinatore: test consenso accettato/rifiutato/omesso (commit `7e0e50f`): osservati 2 FAIL sui casi rifiutato/omesso; fix minimo sul nuovo socio propaga `person.newsletter_consent`. Dopo fix: 103 test collegati PASS e `scripts/test-unit.sh` 1487 PASS (1 warning HarfBuzz preesistente). Prova B precedente: incasso 0,20 EUR, due email e Wallet verificati; pulizia dei dati evento e PDF completata, socio/Auth/rimborso ancora a carico owner.
- Conteggio di questo blocco finora: 2 incarichi Sol di implementazione (agenti riutilizzati), 0 Luna. Review finale indipendente poi avviata e conclusa (vedi esito sotto). Token/costi non disponibili dalla telemetria dell'host.

- Esiti implementazione: PR #74 fix `4995a79` ricevuto e accettato come candidato alla review finale; 160 test Python, 28 Node IAM/discovery e 22 bootstrap/migration PASS. PR #76 fix `f5953cb` ricevuto e accettato come candidato; 56 test focalizzati, 1487 unit PASS sul ramo dedicato, simulazione 500 destinatari/16 invocazioni/500 tentativi distinti. Primo avvio unit dalla cwd errata: 2 errori import config; riesecuzione dalla directory prevista passata.
- Dispatch finale `launch_block_final_review`: `gpt-6.1-sol` high, contesto nuovo, review indipendente del candidato cumulativo `9b182bd9` e del fix separato #74 `4995a79`. Nessuna mutazione applicativa/cloud autorizzata al revisore. Stato: concluso; verdetto finale sul candidato applicativo `f8b5d641` e su #74 `4995a79`, nessun P1/P2/P3 residuo.
- Candidato cumulativo coordinatore: 1490 unit PASS (1 warning HarfBuzz preesistente), tooling 294 PASS, Node config 87 PASS, API emulator 527 PASS prima dell'integrazione location (provider reali disabilitati), contratti API 0 errori, configurazione Firebase valida. Scanner sui file versionati e sul diff: 0 rilievi. Scanner dell'intero worktree: 27 segnalazioni nei soli artifact .firebase locali non versionati; nessun valore stampato e nessuna allowlist ampliata.
- Conteggio aggiornato del blocco: 2 incarichi Sol di implementazione più 1 review finale indipendente, 0 Luna. Token/costi non disponibili. Nessun merge main, nuovo deploy o modifica IAM eseguiti fin qui.

- Review finale: accettato e corretto 1 ulteriore P2 nel contratto SDK MailerSend. I rifiuti 429/503 diventavano eccezioni con response, e Retry(total=0) poteva sollevare MaxRetryError prima di conservarla. Commit `6691d31`: solo nel percorso bounded, `raise_on_status=false` e status/payload dalle eccezioni con `response is not None`; timeout senza risposta resta incerto. RED/GREEN provato con SDK reale, Session.request stub e HTTPAdapter reale su fixture loopback; 5 nuovi casi PASS. Nessun nuovo incarico/modello: correzione dello stesso task.
- Candidato applicativo finale `f8b5d641`: coordinatore `scripts/test-unit.sh` 1495 PASS (1 warning HarfBuzz); revisore indipendente 28 test location/consenso/mail PASS e render PDF reale una pagina A4. PR #74: revisore 160 Python + 28 Node PASS. Prima esecuzione del reviewer con Node di sistema ha fallito il guard Node22; riesecuzione con Node22.23.4 passata. Risultati accettati dal coordinatore; nessun rilievo residuo.
- Pubblicazione: PR cumulativa #79 aperta draft sul primo candidato per avviare CI; aggiornata col delta finale e resa pronta dopo review. PR #74 aggiornata a `4995a79`, senza merge né attivazione trigger. Il repository richiede `verify` e non ha auto-merge abilitato: nessun bypass o modifica delle impostazioni. Il nuovo Release main potrà iniziare solo dopo CI verde e merge; produzione resta al gate esplicito. CI pendente non dichiarata passata.


## 30/11/2026 — instradamento deterministico dei rilasci

- Owner ha approvato normale/rapido/emergenza, selezione automatica deterministica e sola richiesta esplicita per l'emergenza, quindi ha autorizzato implementazione in PR separata dalla #79. Piano conciso nella sezione policy di RELEASE_FLOW.md; nessun nuovo documento duplicato.
- Dispatch `release_routing_classifier`: `gpt-6.1-sol`, reasoning high, contesto nuovo, ownership dei soli nuovi classificatore/allowlist/test. Il tool ha risposto con limite d'uso dell'host prima di produrre file. Worktree verificato pulito; nessun risultato accettato e nessun modello alternativo selezionato.
- Implementazione proseguita dal coordinatore nel modello attivo dell'host, senza dichiarare cambi di modello. Classificatore basato su ultima produzione verificata e intero diff; no-deploy fuori pacchetti, allowlist statica, no rename/delete/symlink/mode changes, mode emergency solo owner/manual/deploy con motivo. Guard rapido sui digest prima dell'autenticazione e scope senza backend/rotazioni, riconfermato in check/snapshot/deploy.
- RED/GREEN: 10 blocchi rapidi mancanti riprodotti prima del fix; matrice workflow prima 23 FAIL/14 PASS poi 37 PASS; 3 ulteriori casi di provenienza/versioni boolean false-positive riprodotti e corretti. Nuovo modulo inizialmente assente (52 errori di setup), poi regressioni passate. Verifica finale: tooling 405 PASS, configurazione Node22 87 PASS, unit backend del ramo main base 1484 PASS (1 warning HarfBuzz preesistente). Nessun provider reale richiamato.
- Review indipendente ancora da eseguire: Sol 6.1 non disponibile per quota. Nessuna auto-approvazione, merge, deploy, attivazione emergenza o modifica IAM. PR da mantenere draft finché review e CI non sono completate.
- Conteggio: 1 tentativo Sol di implementazione fallito, 0 incarichi delegati completati, 0 Luna. Token/costi non disponibili dalla telemetria dell'host.

- Chiusura del blocco precedente: #79 ha ottenuto verify SUCCESS sullo SHA `f01cf4f`; merge normale autorizzato eseguito in `fd2fd33d`, avviando Release main `46483942467`. Nessuna approvazione produzione eseguita. Integrato main nel ramo routing, conservando entrambi i registri nel solo conflitto di documentazione; nuova automazione ancora non attiva.
- Prova di sola lettura del nuovo baseline reader: manifest autentico della run produzione `46441097157`, SHA `10d8e04f`, corrispondente alle due identità live; nessuna mutazione cloud. Dopo integrazione main: tooling 405 PASS, unit 1495 PASS (1 warning HarfBuzz preesistente); Node config 87 PASS riutilizzabili perché main non ha modificato sito/tooling Node. Diff feature senza errori whitespace e scanner segreti 0 rilievi.


## 01/12/2026 — ripresa review indipendente del routing

- Verifica coordinatore: PR #80 head `bd9222e`, CI verify SUCCESS (run `46484526294`), ancora draft. Rilascio #79 `46483942467`: staging e production-gate SUCCESS, produzione waiting; nessuna approvazione produzione data. Health produzione backend/sito `ok`, backend ancora quello della precedente produzione.
- Dispatch `release_routing_final_review`: `gpt-6.1-sol`, reasoning high, contesto nuovo, review finale in sola lettura/test offline di `fd2fd33d..bd9222e`. Nuovo tentativo nel giorno successivo al limite di quota, senza scegliere modelli alternativi; perimetro e ownership dei soli test/letture comunicati, nessun cloud o mutazione applicativa autorizzati al reviewer. Stato: concluso e accettato dal coordinatore. Review indipendente di `bd9222e` rispetto a `fd2fd33`: nessun P1/P2/P3; 270 test focalizzati PASS e diff check pulito. Nessuna modifica applicativa o cloud eseguita dal reviewer. Il controllo SSR a 512 Mi resta da eseguire al prossimo deploy del sito.
- Conteggio di questo seguito: 1 incarico Sol di review concluso e accettato, 0 Luna. Token/costi non disponibili dalla telemetria dell'host.


## 01/12/2026 — prestazioni admin, candidato integrato

- Blocco approvato owner: eventi/dettaglio/soci, regressioni, poi unico workflow normale con #79 e #80.
- Dispatch `admin_events_performance`: `gpt-6.1-sol`, high, contesto nuovo; conteggi eventi/repository e test,
  preservando dati e semantica. In corso; nessuna modifica cloud o configurazione autorizzata al task.
- Dispatch `admin_startup_diagnosis`: `gpt-6.1-sol`, high, contesto nuovo; prima diagnosi import isolati,
  poi ownership circoscritta a package __init__ e test subprocess per lazy export compatibili. In corso.
- Dispatch `admin_scoped_frontend`: `gpt-6-luna`, medium, contesto nuovo; chiamate frontend filtrate per
  evento/anno e regressioni URL, comportamento specificato, nessuna mutazione di pagamenti. In corso.
- Coordinatore: filtro acquisti lato backend e compatibilita legacy, prove su emulatore e integrazione.
- Conteggio iniziale: 2 incarichi Sol, 1 Luna. Token/costi non disponibili dalla telemetria host.

- Luna: ricevuto e accettato dal coordinatore il diff frontend; RED URL senza filtro riprodotto,
  GREEN 3 test Node22 e contratti126ref/130export validi. Test URL eseguono servizi reali con trasporto
  sostituito; componenti JSX compilati, effetti React non eseguiti nel test. Prova end-to-end del filtro
  lato API tramite Firestore emulato nel blocco coordinatore.
- Sol eventi: ricevuto il conteggio nativo, review coordinatore accettata come candidato;8 RED e33 GREEN
  dichiarati dal task, prova emulatore ancora da integrare. Fallback errore->0 preesistente conservato;
  chiamanti limitati a list/detail admin, nessun uso in capacita/pagamenti.
- Sol import: ricevuti due package lazy exports e regressioni subprocess; review coordinatore accettata
  come candidato.4 nuovi test GREEN; il run concorrente del task ha intercettato3 test acquisti ancora RED
  prima dell'implementazione root, da rivalidare nel blocco integrato.

- Dispatch finale `admin_integrated_final_review`: `gpt-6.1-sol`, high, contesto nuovo, review read-only
  di `bd9222e..5f59198` e integrazione con routing gia revisionato.61 Python e3 Node indipendenti PASS.
  Un P2 accettato: pagina codice sconto filtrata per evento avrebbe escluso acquisti legacy collegati
  al codice senza ref evento coerente; ripristinata sola chiamata getAllPurchases() di quel chiamante.
  Coordinatore ha riprodotto RED eseguendo loader/filtro reali della pagina (righe legacy/conflicting
  scomparse), poi GREEN4 test. Nessun altro P1/P2/P3; follow-up della stessa review per confermare il fix.
- Verifica integrata coordinatore:1510unit,405tooling(Node22),529API emulatore,91Node PASS;
  build deterministica PASS, lint0errori/53warning preesistenti. Primo tooling conNode25:1FAIL discovery,
  riavviato conNode22 previsto e405PASS. Scanner diff0. Configurazione e contratti126ref/130export validi.
- Benchmark53.749documenti/4000soci/50eventi PASS: lista eventi21801->50documenti+50aggregazioni,
  dettaglio4001->1documento+1aggregazione; acquisti evento7061->1700documenti e4167407->989289byte;
  soci elenco4000->3200documenti applicando anno. Tempi locali non equivalgono a latenza cloud o costi.
- Conteggio finale blocco:3 incarichi Sol (2 implementazione/diagnosi,1review),1Luna; task counts soltanto,
  token/costi non disponibili. Nessuna produzione ancora modificata da questo blocco.

- Follow-up stesso reviewer: `f998878` P2 risolto,4 Node indipendenti PASS, benchmark assertions e diff
  controllati, nessun P1/P2/P3 residuo. Verdetto accettato dal coordinatore; nessun ulteriore incarico.

- Benchmark finale con assert espliciti sui conteggi di tutti i50eventi e sul dettaglio piu popolato:
  PASS,100s; esito accettato. Scanner su tutti i file versionati e diff:0rilievi. Candidato pronto per CI;
  produzione ancora alla versione precedente e workflow79 fermo al gate.


## 01/12/2026 — controllo rollout SSR

- CI finale80 `46610482905` SUCCESS; merge `f0561b1`, release `46614973125` staging SUCCESS,
  produzione WAITING (non approvata). Vecchio run79 `46483942467` annullato mentre fermo al gate,
  previa spiegazione owner: nessuna produzione aggiornata da quel run.
- Controllo manuale rileva SSR staging256Mi/CPU1 ACTIVE (update2026-12-01T09:51:02Z), attesi512Mi
  precedentemente configurati fuorigit. I postcheck automatici non controllavano memoria: produzione
  non promossa. Nuovo ramo `fix/preserve-ssr-memory` da mainf0561b1.
- Dispatch `preserve_ssr_memory`: `gpt-6.1-sol`, high, contesto nuovo; fix circoscritto configurazione
  generata/digest/verifica SSR e testRED/GREEN. Nessun firebase.json/topologia/IAM/cloud/deploy
  autorizzato al task. Stato in corso, root mantiene gate produzione fermo. Token/costi non disponibili.

- Implementazione `53c5fa6` ricevuta e accettata: SSR512MiB nella sola configgenerata, inclusa nel digest
  sito per forzare ridistribuzione; verifica memoria su percenttraffic e tagdella versioneHostinglive.
  RED/GREEN dei casi memoria/digest/tag,171testrelease PASS;423tooling e91Node PASS, configcanonico valido.
- Dispatch indipendente `review_ssr_memory`: `gpt-6.1-sol`, high, contesto nuovo, review read-only
  `f0561b1..53c5fa6`.171test indipendenti PASS, nessun P1/P2/P3; verdetto staging accettato dal coordinatore.
- Limite: accesso effettivo OIDC a Hosting /channels/live e memoria distribuita da provare nel prossimo
  staging. Ruoli documentati compatibili, nessun grant aggiunto. SDKunsafePins salta quel read sui deploy
  live: i precedenti deploy riusciti NON provano l'accesso. Lettura rootREST conidentita gcloud preesistente
  ha risposto403, senza tentare principal alternativi. Nessun dato/credenziale esposto.
- Totale seguito SSR:2 incarichiSol (implementazione e review),0Luna. Token/costi non disponibili.

## 30/11/2026 — trigger Firestore su staging, passi 1-2 (Claude Code)

- Opus, effort high: 1 incarico delegato, implementazione dei passi 1 e 2 del piano `2026-11-29-staging-triggers.md`
  (pipeline staging con trigger, strumento di attivazione a secco per default, documentazione) sul branch
  `feat/staging-triggers-pipeline`. Cloud: solo letture su staging (IAM di progetto, ruoli, inventario funzioni,
  Eventarc, database Firestore); nessuna scrittura, nessun deploy, prova a secco reale non eseguita (richiede l'ADC
  dell'owner).
- Verifica locale: `scripts/tests` 312 PASS, `npm run test:config` 92 PASS, test di guard della migrazione di
  produzione 9 PASS. CI non ancora eseguita. Review indipendente non eseguita.
- Task delegati: 1; token e costi non disponibili.


## 01/12/2026 — programma operativo approvato

- Owner ha approvato il piano primi5blocchi e la prima parte WS4 letture soci/acquisti.
  Piano versionato012ef24, approvazione27fdea6; produzione precedente e742de8 verificata riuscita.
- Definizione funzionale committata prima della delega: docs/process/agents/staging-trigger-integration.md.
- Dispatch integrate_staging_triggers: gpt-6.1-sol, high, contesto nuovo; integrare PR74 con main
  nel ramo work/staging-triggers-current, codice/test e verifiche soltanto. Nessun cloud/IAM/attivazione
  o push/merge main autorizzati al task. Stato in corso. Root mantiene documenti/prerequisiti/gate.
- Integrazione locale: conflitto MODEL_USAGE_LOG risolto conservando entrambe le storie; conflitto test
  di competenza Sol. Nessun dato di produzione modificato. Conteggio1incaricoSol,0Luna; costi/token
  indisponibili dalla telemetria host.

- integrate_staging_triggers concluso e candidato accettato dal coordinatore:443tooling PASS (2warning
  dipendenze Google preesistenti),97Node PASS.2regressioni con plan_release e manifest reali: drift sito
  ammesso per attivazione, drift backend rifiutato. Nessun firebase.json/backendtopologia modificato.
- Dispatch finale review_staging_triggers_current: gpt-6.1-sol high, contesto nuovo, definizione funzionale
  versionata prima del dispatch; solo letture e test locali, nessun cloud. Stato concluso; esito nel seguito.
- FileADC operatore non indicato nell'ambiente; nessun file corrispondente trovato nello scratch locale.
  Richiesto solo percorso all'owner tramite domanda asincrona, senza credenziali/token. Dryrun cloud non eseguito.

- Review indipendente review_staging_triggers_current conclusa su ba0248c, accettata: nessunP1/P2/P3;
  191Python e28Node indipendenti PASS. Solo candidato trigger; email-tests job ancora da implementare.
- Owner ha indicato mcp-backend/functions: trovati accountservizio, incompatibili col confine OAuth
  personale del tool. ADC personale standard esistente authorized_user,0600, quota su produzione;
  preparata copia privata0600 nello scratch escluso da git con sola quota staging. Originale intatto,
  identita/scopi/permessi invariati; CLI deve verificare email OAuth operatore. Nessun grant o cloudwrite.
- Preparazione WS3 in sola lettura: nessun canale Monitoring trovato in produzione.129record admin200
  restituiti nel campione24h (limite2000); mescola versioni prima/dopo release, non baseline di una sola versione.
  P50/p95 aggregati NON usati per attribuire benefici al nuovo codice. Campione locale .local/admin-authenticated-baseline-20261201.json.

- Preflight reale a304a96 senza --apply: controllo cloud ha raggiunto il CLI; validate passa,
  plan fallisce con diagnostica soppressa/unclassified. Nessun trigger o binding applicato.
  Diagnosi separata sull'identita: OAuth token disponibile, email coincide con operatore ed e verificata;
  nessun token/email grezzo stampato. Nessun reset/grant o principal alternativo.
- Fix round dello stesso task Sol integrate_staging_triggers: riuso reportEntryFailure/installFailureReporter
  esistenti nel CLI trigger. Test processo Node reale prima RED per categoria assente, poi GREEN con
  exit1/categoria/senzaSENTINEL,stack,stdout.443Python/98Node PASS; nessun cloud dal subagent.
  Candidato accettato per follow-up della stessa review indipendente, non nuova attivazione autorizzata.

- Follow-up review ha riprodotto P2 privacy nel nuovo reporter: JSON.parse su ADC sintetico malformato
  tronca il testo a10caratteri e puo eludere la maschera16caratteri. Accettato; nessun ADC reale malformato
  utilizzato o esposto. FixroundSol: includeMessage:false per catch eCLIhook operatore; default pipeline
  invariato. RED/GREEN childreale+hook;100Node e204Python mirati PASS. Da confermare con follow-upreview.
- Diagnosi reale faseplan: API IAMspecifica progetto risponde404 agli agent Google-managed. Risponde404
  anche agli agent GCF/CloudBuild gia usati, quindi NON prova che PubSub sia assente. gcloud usa wildcard
  e risponde403, con ambiguita documentata. Correzione della precedente ipotesi 'account mancante':
  esistenza non determinata. Nessuna identita generata o IAM cambiato; Sol sta verificando contrattoSDK
  e comportamento corretto di un planner realmente readonly prima di proporre modifiche.
- WS3riconciliato01/12: dashboardMCP-Operazioni presente,0allarmi/0canali, billing_export senza tabelle.
  BrowserChrome lettura: Standardusagecost DISABLED (ancheDetailed/Pricingdisabled), nessuna impostazione
  modificata. Ownerha scelto destinatario allarmi, salvato solo in.local privata e non in git.
- Baseline postrelease46635307749 (soloHTTP200, dopo12:21:25UTC): eventi22campioni mediana345,815ms,
  p95832,886ms e13doc/13aggregazioni mediane; acquisti7campioni825,144/2909,679ms e1385docmediani;
  soci10campioni1389,539/1531,135ms e698docmediani. Durataapp, non startup/latencybrowser; piccoli campioni.

- Privacyfix c9436c2 confermato dalla stessa review:31Node indipendenti PASS, nessunP1/P2/P3 residuo.
- Ruling su planner Google-owned registrato nel piano approvato e nel piano trigger: veri dryrun propongono
  due inizializzazioni, apply esplicito le esegue prima dei grant, con journal dei parziali e solo grantmanuali
  mancanti/subset approvato. Nessuna API enable, account/ruolo/progetto extra o cancellazione di identita.
- Fix stesso task Sol integrate_staging_triggers:447Python,102Nodeconfig,9Node migration PASS;2warning
  Google dipendenze preesistenti. RED/GREEN su simulazione readonly, SDKboundary, LRO, approvazione target,
  ordine ensure/grant, ruoli automatici, parziali, drift IAM e propagazione. Nessun cloud dal subagent.
  Da sottoporre a follow-up indipendente prima di nuovo preflight reale. Nessuna attivazione autorizzata.

- Follow-up finale review_staging_triggers_current su23e0675:195Python/33Node indipendenti PASS,
  nessunP1/P2/P3; preparazione codice accettata. Reale completamento dryrun/IAM/inizializzazioni/attivazione
  restano non provati e non autorizzati. Primo blocco non chiuso; job email-tests ancora assente.

## Claude Code, 01/12/2026: backend restructuring, blocchi 2 e 3

Due incarichi delegati.

- Agente `web-fetch` (modello predefinito dell'host): lettura della guida Google sul billing export. Concluso; esito
  usato per confermare che la guida documenta solo l'attivazione da console.
- `[Sonnet]` high: unica review indipendente del blocco `28e926f..2dde5eb`, sola lettura. Conclusa: nessun P1/P2; 1513
  test backend passati nella review; due P3. Corretto il test mancante sui risultati tardivi di acquisti ed eventi
  (fallisce senza la protezione, 7/7 con la protezione). Accettato come limite il secondo: un errore di import
  dell'SDK diverso da `ImportError` emergerebbe al primo invio invece che all'avvio.

## Sessioni Claude Code

| Modello | Incarico delegato | Effort | Stato ed evidenza |
|---|---|---|---|
| Sonnet 5.5 (Claude Code) | `ws9_admin_next_review`: review indipendente in sola lettura di acquisti, tessere, newsletter, eventi (perimetro Task 3) | high | Concluso e accettato: approvato, 0 Critical/0 Important/2 Minor |
| Sonnet 5.5 (Claude Code) | `ws9_admin_next_final_review`: review indipendente in sola lettura di tutto il ramo `feat/ws9-admin-next` (5febb85..3befac8) | high | Concluso e accettato: pronto "con correzioni" (ready to merge with fixes), 0 Critical/3 Important/8 Minor |
| Claude Code (Sonnet 5, sottoagente diretto, nessuna delega) | Giro di fix sui rilievi della review finale: 2 Important e 8 Minor corretti (1 Important, le email omaggio, parcheggiato come workstream separato); test e fix aggiunti a `tests/admin-next-logic.test.cjs` | n/d (implementazione diretta, non delega Luna/Sol) | Concluso: `node --test tests/admin-next-logic.test.cjs` 39/39 PASS, eslint `app/admin-next components/admin-next` 0 errori/1 warning preesistente, `npm run test:config` 150/151 (unico fallimento noto e preesistente, `deployment-iam-guard.test.cjs:519`) |
| Claude Code (19/12, admin parity ed email in background) | 19 incarichi delegati: implementazione (blocchi 1, A, B, 2-3, 4, email), 6 revisioni, giri di correzione; Sonnet medium salvo il primo giro email su Opus | medium | 4 interrotti dai limiti d'uso (email Opus e blocco A: ripresi; revisione finale e prova completa: eseguite dal coordinatore). Unit 1655/1656, synthetic_api 559/559, `test:config` 194/195 (lo stesso caso fallisce su main), contratti 0 errori, compilazione sito ok. Build ufficiale (Node 22) e click end-to-end non eseguiti in locale. Token/costi non disponibili |
| gpt-6.1-sol | 2026-12-22 · 1 revisione indipendente del controllo di promozione PayPal Sandbox e isolamento staging | high | Accettata senza rilievi bloccanti. Verifica locale del coordinatore con 539 test script e 168 API, inclusa successiva estensione allo sconto. IAM e carte Sandbox da verificare in staging. Token e costi non disponibili. |
| gpt-6.1-sol | 2026-12-22 · 1 revisione indipendente della registrazione atomica del tentativo e della classificazione PayPal | high | Accettata senza rilievi bloccanti. 1670 unit con Firebase Functions 0.5.0. Suite API completa con 564 passaggi e due aspettative aggiornate per il nuovo timestamp, poi file dei pagamenti verificato con emulatore. Token e costi non disponibili. |
| gpt-6.1-sol | Revisione del recupero differito, seguita da verifica delle correzioni e dell'identità Cloud Tasks | high | Accettata con correzioni. Sconto e posto vengono rilasciati insieme, invocazione limitata all'identità task, e i pagamenti riusciti con esito locale incompleto restano manuali finché il rimborso e l'emissione non condividono una protezione. 1716 unit con Firebase Functions 0.5.0, 544 test degli script e 45 scenari mirati di recupero. Token e costi non disponibili. |
| gpt-6.1-sol | 1 revisione della classificazione PayPal osservata in Sandbox e della prova Cloud Tasks nel deployment | high | Accettata senza rilievi bloccanti. Casi rifiutato, incerto e ripetuto verificati con esecuzione locale del worker su Firestore staging e PayPal Sandbox. La consegna reale resta da verificare dopo l'attivazione controllata. Token e costi non disponibili. |
