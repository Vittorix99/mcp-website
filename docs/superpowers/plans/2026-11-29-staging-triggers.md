# Staging completo di trigger Firestore

Stato: bozza del 2026-11-29, in attesa di approvazione. Nessuna modifica cloud o al codice eseguita.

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
| Rientro | eliminare gli 8 trigger e annullare la PR; il rollback del traffico non ripristina Eventarc |

Costo aggiuntivo atteso basso, non stimato.

## Approvazioni

1. Questo piano.
2. La creazione cloud del passo 3, dopo aver visto la prova a secco.
