# WS5 — Primo blocco: ogni funzione carica solo il proprio codice

Stato: approvato dal proprietario in chat il 2026-11-29 ("per ora facciamo solo A").

## Problema

Ogni funzione e un servizio con 0,333 vCPU e concorrenza 1, e `main.py` importava tutto il backend. A freddo le funzioni
admin rispondevano in 10,3-12,7 s (produzione) e 11,8-14,8 s (staging); a caldo in 0,2-0,5 s. Nei log di un avvio circa
2 s sono contenitore e Python, circa 8 s l'importazione dell'applicazione.

## Modifica

- `main.py`: tabella `EXPORTS` (unica fonte per la scoperta Firebase e i contratti API). Nel runtime distribuito
  (`K_SERVICE` + `FUNCTION_TARGET`) importa solo il modulo della funzione; scoperta di deploy, test e target sconosciuti
  caricano tutto.
- `utils/pdf_template.py`: ReportLab e WeasyPrint importati al primo documento.

Importazione locale: 0,48 s prima; dopo 0,23 s (statistiche), 0,29-0,30 s (eventi, soci, trigger), 0,32 s (acquisti,
pagamento). Il guadagno in cloud non e ancora misurato.

## Rischi e prove

- Un import che dipendeva dall'ordine romperebbe una sola funzione: test che avvia da sola ognuna delle 141.
- Una libreria PDF guasta non blocca piu l'avvio: test di generazione reale in CI; dopo il rilascio, generare un
  biglietto o una tessera veri.
- E il primo rilascio di backend dalla pipeline OIDC in produzione; il rollback in produzione non e mai stato eseguito.

## Misura

`scripts/observability/probe_cold_start.py --environment staging` (e `production`) su funzioni ferme, prima e dopo.
Base staging 29/11, 12 funzioni: 11,8-14,8 s a freddo.

Esclusi da questo blocco: CPU e concorrenza, raggruppamento delle funzioni, istanze minime, letture del database.


## Blocco admin — 01/12/2026

Approvato in chat: ottimizzare eventi, dettaglio evento e soci, aggiungere regressioni,
integrare con #80 e con le correzioni #79 gia su main, poi un unico rilascio normale fino a produzione.

- Riutilizzare il benchmark sintetico WS3 (4000 soci, 50 eventi) come base; confrontare letture,
  aggregazioni e payload dopo le modifiche. I tempi locali non sono latenza di produzione.
- Conteggi partecipanti esatti tramite aggregazione, senza scaricare tutte le registrazioni.
- Dettaglio evento: acquisti filtrati dal backend con compatibilita ref_id/event_id, soci per anno.
- Importare solo le dipendenze necessarie ai GET admin, preservando gli export dei pacchetti.
- Test RED/GREEN dei casi modificati, suite unit/config, API su emulatore, review finale Sol high.
- Candidate unico nella #80; CI e staging prima della produzione; sostituire il vecchio run #79
  in attesa soltanto quando il candidato e pronto. Le regole rapide non si applicano a questo backend.
- Configurazione cloud, CPU, concorrenza, istanze minime e trigger invariati. Al deploy verificare
  SSR a 512 Mi e misurare prime richieste e richieste calde senza attribuire al cloud i tempi locali.


### Evidenza del blocco admin

- 1510 unit backend,405 tooling,529 API emulatore,91 Node PASS; build PASS, lint0errori/53warning
  preesistenti. Test RED/GREEN dei filtri, conteggi, import e compatibilita dei codici sconto legacy.
- Benchmark sul medesimo corpus WS3: lista eventi21801->50documenti letti+50aggregazioni (50eventi),
  dettaglio4001->1documento+1aggregazione, acquisti nel dettaglio7061->1700documenti e4,17->0,99MB,
  soci per anno4000->3200documenti. Aggregazioni contate separatamente: non sono letture fatturate zero.
- Import locali freschi: eventi0,288->0,236s, acquisti0,314->0,223s; SDK estranei assenti anche nel primo
  GET autenticato. Nessuna promessa di equivalenza tra questi tempi e cold start cloud.
- Review Sol high: corretto un P2 prima del merge. La pagina codice sconto mantiene elenco acquisti
  completo per non perdere righe legacy legate al codice senza ref evento coerente; dettaglio evento
  puo usare il filtro server equivalente al precedente filtro client.
- Risultati locali in `.local/staging/admin-benchmark-before-20261201.json` e `admin-benchmark.json`;
  log verifiche `.local/admin-*-20261201.log`. CI e staging del candidato integrato restano gate separati.


### Prima misura staging del candidato integrato (01/12)

Sonda non autenticata401, nessun handler/lettura: admin_get_all_events5,07s prima/0,25s seconda;
get_all_purchases5,39/0,20s; get_memberships5,99/0,21s. Prima chiamata non certificata cold senza correlare
log avvio; nessuna prova di beneficio sugli handler autenticati in cloud. L'attesa iniziale rimane.
Log `.local/admin-staging-probe-20261201.log`. Produzione non promossa: SSR staging256Mi rilevata,
fixconfig512/digest/verifica nel ramo `fix/preserve-ssr-memory`, review indipendente171test senza rilievi.
