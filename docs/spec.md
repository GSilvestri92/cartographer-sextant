# Specifica di Sextant

Fonte: [proposta di requisito](https://claude.ai/artifact/9ByRPAXPsr88goqcyyA1bZ#0c2df610-74ea), letta il 2026-12-23. Le parti segnate **Verifica** vengono dai controlli fatti lo stesso giorno su documentazione e sorgente di Cartographer 0.33.0, la versione installata, e sul codice di astrolabe 0.3.0, chatllm 0.2.0 e Inset 0.1.0. Astrolabe 0.4.0 contiene le modifiche che servivano.

Sextant risponde a una domanda leggendo la KB, cita i concept usati e ne disegna il sottografo. Il sestante fa il punto: da una domanda ricava dove sei sulla carta.

I termini sono definiti in [GLOSSARY.md](../GLOSSARY.md), le decisioni in [adr/](adr/).

## Come si divide il lavoro

Sextant cerca nella KB e risponde; per i modelli e per il grafo usa altri due plugin: [ADR 0004](adr/0004-ricerca-e-risposta-in-sextant.md).

| Plugin | Ruolo |
|---|---|
| [astrolabe](https://github.com/elmassao/cartographer-astrolabe) | Parla con i modelli. Dalla 0.4.0 accetta timeout e tetto ai token per ogni chiamata, riporta la destinazione di ogni modello e ha i backend per Claude e chat completions |
| [Inset](https://github.com/GSilvestri92/cartographer-inset) | Calcola il sottografo con `subgraph` ([contratto](https://github.com/GSilvestri92/cartographer-inset/blob/main/docs/adr/0002-contratto-di-subgraph.md)) |
| Sextant | Ricerca, risposta e focus; pagina con risposta e grafo, controllo a mano dei nodi |

Il ciclo di ricerca e i prompt vengono da [chatllm](https://github.com/elmassao/cartographer-chatllm), deprecato dal suo proprietario. Siamo contributor di astrolabe: le modifiche entrano con una PR approvata dal proprietario `elmassao`.

## Manifest

```yaml
schema: 2
name: sextant
version: 0.1.0
display_name: Sextant
description: Ask the KB; the answer cites its concepts and focuses the graph on them.
cartographer: ">=0.33.0"
depends:
  astrolabe: ">=0.4.0 <1.0.0"
  inset: ">=0.1.0 <1.0.0"
components:
  server:
    sdk: {scripts: 1}
    # Searches and reads the pages, as the caller. No net and no env: the models
    # are reached through astrolabe, under its own permissions and pin.
    permissions: {kb: read}
  atlas:
    sdk: {page: 1}
# settings: vedi sotto
```

Sextant chiede solo `kb: read`, per cercare e leggere le pagine come l'utente che fa la domanda. Modelli e chiavi si configurano in astrolabe.

| Impostazione | Predefinito | Cosa limita |
|---|---|---|
| `max_rounds` | 2 | Giri di ricerca |
| `search_limit` | 6 | Risultati letti da ogni ricerca |
| `max_pages` | 6 | Pagine date al modello |
| `max_context_chars` | 24.000 | Caratteri di pagine dati al modello |
| `history_turns` | 6 | Coppie domanda-risposta mandate come storia |
| `num_ctx` | 16.384 | Contesto chiesto a Ollama |
| `search_timeout`, `search_max_tokens` | 90 s, 2.000 | Ogni chiamata al modello in «cerca» |
| `answer_timeout`, `answer_max_tokens` | 270 s, 4.000 | La chiamata al modello in «rispondi» |

I timeout devono stare sotto il `call_timeout` del pin, che copre l'intero passo.

## Modelli

| Destinazione | Provider | Come si raggiunge |
|---|---|---|
| Locale | Ollama, per primo `gemma4:12b` | `ollama.internal` |
| Cloud | Claude | Messages API, `api.anthropic.com` |
| Cloud | Gemini | Chat completions, `generativelanguage.googleapis.com/v1beta/openai` |

- **Modello locale.** `gemma4:12b` occupa circa 8 GB e dovrebbe stare intero nei 16 GB della scheda. `gemma4:26b`, usato da risparmione, è più accurato ma ne occupa circa 19: si prova dopo, cambiando un'impostazione.
- **Claude** non passa dallo strato compatibile con OpenAI, che [Anthropic consiglia solo per prove e confronti](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk).
- **OpenAI** funziona già con il backend `responses` di astrolabe, ma non è tra i criteri della v1. llama.cpp e LM Studio potranno usare il backend chat completions, senza garanzie nella v1.
- **Gemini** richiede un progetto con fatturazione attiva: [i termini](https://ai.google.dev/gemini-api/terms) escludono l'uso dei testi per migliorare i prodotti solo nei servizi a pagamento.
- `ollama.internal` va associato a `127.0.0.1` nel file hosts. Sul computer dell'utente la riga c'è dal 2026-12-23.

**Destinazione.** La dichiara l'operatore, perché l'indirizzo non basta: un adattatore locale può mandare i testi a un servizio esterno. Un modello non elencato tra i locali risulta cloud, così un errore di configurazione avvisa in più e mai in meno. All'apertura la pagina sceglie un modello locale. Se non ce n'è nessuno, lo sceglie l'utente.

## I tre passi

La pagina guida ogni domanda con tre chiamate: [ADR 0002](adr/0002-tre-passi-guidati-dalla-pagina.md).

| Passo | Cosa fa | Chiamate al modello | Limite per chiamata al modello | Limite del passo |
|---|---|---|---|---|
| Cerca | Il modello scrive le ricerche, lo script sceglie le pagine | 1 o 2 | 90 s | 5 min |
| Rispondi | Rilegge le pagine scelte, scrive risposta e focus | 1 | 270 s | 5 min |
| Grafo | Chiede il sottografo a Inset, con il focus come seed | nessuna | – | 60 s |

I 30 secondi liberi in «rispondi» servono a rileggere le pagine. I 90 secondi non sono bastati al primissimo caricamento di `gemma4:12b`, subito dopo averlo scaricato; i successivi hanno richiesto circa 7 secondi. Il pin dell'utente usa quindi `search_timeout: 140`, che con due chiamate resta entro i 5 minuti.

Il `call_timeout` vale per plugin e non per tool. I 60 secondi del grafo si ottengono quindi dal pin di Inset, che fa da tetto quando lo chiama Sextant.

La v1 ha solo il modo che la proposta chiamava `context`: il modello non riceve strumenti. Il modo `tools` si riapre se le risposte mancano pagine che la ricerca non trova.

### Tool chiamabili dalla pagina

Tutti registrati `atlas=True` e `writes=False`.

| Tool | Riceve | Restituisce |
|---|---|---|
| `models` | Backend | Modelli di quel backend, con destinazione. Mai le chiavi |
| `search` | Conversazione (storia e domanda), modello | Id e titoli delle pagine scelte, ricerche fatte, giri, consumi |
| `answer` | Conversazione, modello, id delle pagine | Risposta, focus con i motivi, origine del focus (`focus_source`), citazioni scartate, se è troncata, pagine lette, modello, consumi |
| `graph` | Seed, profondità, hub espansi | Il risultato di `subgraph` |

### Limiti per domanda

- 24.000 caratteri di pagine, circa 10.000 token.
- 4.000 token scritti per la risposta, ragionamento compreso.
- Le ultime 6 coppie domanda-risposta come storia. La pagina toglie le più vecchie se il messaggio supera 64 KiB.

## Focus

Il modello lo scrive in un blocco dopo la risposta, una riga per pagina con il motivo: [ADR 0003](adr/0003-focus-in-un-blocco-finale.md).

| Il modello | `focus_source` | Sextant |
|---|---|---|
| Elenca nel blocco almeno una pagina che gli è stata data | `block` | Usa quelle pagine, con i motivi |
| Cita una pagina inesistente, o che non gli è stata data | – | Non la conta come fonte e lo segnala: «Cited, but not among the pages the model read». Non dice che è inventata: può esistere, e il modello l'ha vista solo come link. Nel testo resta, ma non è un link |
| Non scrive il blocco, o la risposta è troncata, ma cita pagine nel testo | `citations` | Usa quelle citazioni, senza motivo. Se la risposta è troncata, lo dice |
| Scrive un blocco vuoto, o con la sola parola `none` | `empty` | «The KB does not say»: nessun grafo, e mostra le pagine lette |
| Non scrive il blocco e non cita nulla | `none` | Mostra la risposta con l'avviso «The model did not say which pages it used, or whether the KB has the answer», nessun grafo |

Gli id si controllano prima di chiamare Inset, che rifiuta un seed inesistente o un elenco vuoto.

## Requisiti

1. **Focus scelto dal modello.** I risultati della ricerca non bastano: tra i candidati possono esserci pagine estranee alla domanda.
2. **Citazioni.** Ogni affermazione rimanda a un concept. Se la KB non ha la risposta, Sextant lo dice e non inventa.
3. **Sola lettura.** Il modello non vede strumenti. Il testo dei concept è trattato come dato, non come istruzione.
4. **Destinazione visibile.** La pagina indica sempre se il modello scelto è locale o cloud. Il testo della KB va in cloud solo se l'utente sceglie un modello cloud.
5. **Consumi visibili.** Ogni risposta mostra i token e le chiamate al modello.
6. **Controllo a mano.** Dopo la risposta si possono fissare o togliere nodi e cambiare profondità, senza richiamare il modello. Un nodo fissato diventa un seed. Togliere un seed ricalcola il grafo; togliere un altro nodo lo nasconde soltanto, e si può rimettere. Il grafo parte a profondità 1.
7. **Un grafo per risposta.** Cliccando una risposta precedente torna il suo grafo. I focus non si sommano.

### Attesa

L'interfaccia è in inglese, come quella di Inset. Il modello risponde nella lingua della domanda.

- Messaggi a rotazione, sempre veri e legati al passo:
  - **Cerca:** «Searching the KB…», «Choosing the pages to read…»
  - **Rispondi:** «Reading *titolo*…», «Answering with gemma4:12b, local…», «Other plugins are waiting for this to finish…»
  - **Grafo:** «Drawing the graph around 2 pages…»
- Passo, secondi trascorsi e destinazione restano fissi accanto ai messaggi.
- Le pagine trovate compaiono appena finisce «cerca».
- La risposta compare tutta insieme, senza un finto effetto di scrittura.
- Il grafo già disegnato resta usabile. Le azioni che chiamano il server aspettano la fine del passo.
- **«Stop waiting»** libera la pagina e dice che il modello continua. Per fermarlo davvero bisogna uscire dalla pagina, e la conversazione si perde. Vedi [Modifiche al core](#modifiche-al-core).

### Errori

- Una frase semplice con il passo fallito, il messaggio originale apribile e «Retry» solo per quel passo. Se nel frattempo l'utente ha scelto un altro modello, il pulsante lo nomina con la destinazione. La domanda e i risultati già ottenuti restano.
- Nessun tentativo automatico, e mai un passaggio da locale a cloud da solo.
- Ollama spento non blocca il cloud. In astrolabe l'elenco dei modelli fallisce tutto insieme, quindi la pagina lo chiede per ogni backend, con una chiamata separata.

## Vincoli accettati nella v1

- **Niente streaming né annullamento.** Richiedono una modifica al core.
- **Una domanda alla volta** per tutta l'istanza. Durante un passo gli altri plugin aspettano, e oltre il loro `call_timeout` falliscono con `busy`.
- **Nessun limite di spesa giornaliero.** Un plugin in sola lettura non ha dove tenere un contatore. Il tetto si imposta presso il provider: 5 $ al mese ciascuno, con chiavi dedicate ad astrolabe. Vale quindi per tutti i plugin che lo usano.
- **Chiavi per istanza**, lette da astrolabe nell'ambiente di Meridian.
- **La conversazione si perde** cambiando KB o uscendo dalla pagina.
- **Niente abbonamenti nella v1.** Si usano API.

Per la scala dei costi: una domanda con 10.000 token letti e 1.000 scritti costa circa 0,03 $ con Claude Sonnet 5.6 e 0,0015 $ con Haiku 5.5, ragionamento escluso (stima dai [prezzi](https://platform.claude.com/docs/en/about-claude/pricing) del 2026-12-23).

**Verifica** su Cartographer 0.33.0:

- Un tool restituisce al massimo 1 MiB; un messaggio della pagina pesa al massimo 64 KiB.
- `plugins.call` funziona solo se la dipendenza è fissata sulla stessa KB. Al massimo 4 chiamate annidate e 50 in tutto per chiamata della pagina. Sextant ne annida 1.
- Starlark non ha `try`: un errore del modello fa fallire tutta la chiamata.
- L'attesa del posto unico per gli script consuma il `call_timeout`.
- Ogni `http.request` verso un modello deve passare `timeout`: senza, si interrompe dopo 30 secondi. Il `call_timeout` del pin è al massimo 5 minuti.

Misure del 2026-12-23, su un Meridian 0.33.0 isolato e un finto modello lento:

| Risposta dopo | `timeout` | `call_timeout` | Esito |
|---|---|---|---|
| 40 s | assente | 5m | Interrotta a 30 s |
| 20 s | 10 | 5m | Interrotta a 10 s |
| 45 s | 120 | 5m | Riuscita |
| 130 s | 280 | 5m | Riuscita |
| 40 s | 120 | 20s | Interrotta a 20 s |

Una risposta dopo 260 secondi, con `timeout` 270 e `call_timeout` 5m, è riuscita su 0.33.1.

## Modifiche al core

Da proporre su [BeppeTemp/cartographer](https://github.com/BeppeTemp/cartographer), in due issue separate. La v1 non le aspetta.

| Modifica | Cosa c'è già in 0.33.0 | Cosa manca | Effetto in Sextant |
|---|---|---|---|
| Annullare una chiamata dalla pagina | Dalla lettura del codice, se il browser chiude la richiesta l'interruzione arriva fino alla connessione con il modello. Non provato | Un messaggio di annullamento sulla porta della pagina, in `pluginRelay.ts` | «Stop waiting» diventa «Stop» |
| Streaming | Niente | `http.request` a pezzi, risultato a pezzi dal server, più messaggi verso la pagina | Il testo scorre mentre arriva, e il blocco del focus si trattiene |

## Repository e installazione

Il plugin sta in `plugin/` e non alla radice, perché Cartographer include nel digest anche i file che non riconosce: con il plugin alla radice, ogni modifica alla documentazione obbligherebbe a riapprovarlo. In cambio si installa dalla cartella clonata e non da un URL git, che vuole il manifest alla radice.

```yaml
plugins_dir: <cartella assoluta>
plugins:
  sextant:
    digest: <digest>
    kbs: [cartographer-kb]
    atlas_page: true
    call_timeout: 5m
  inset:
    digest: <digest>
    kbs: [cartographer-kb]
    atlas_page: true
    call_timeout: 60s
  astrolabe:
    digest: <digest>
    kbs: [cartographer-kb]
    call_timeout: 5m
    allow_private_hosts: [ollama.internal]
    allow_insecure_http: true          # Ollama non usa https
    settings:
      models: "gemma4:12b"
      default_model: "gemma4:12b"
```

I tre plugin vanno fissati sulla stessa KB. Per Claude e Gemini si aggiungono al pin di astrolabe:

```yaml
    allow_hosts: [api.anthropic.com, generativelanguage.googleapis.com]
    settings:
      local_models: "gemma4:12b"         # ogni altro modello risulta cloud
      anthropic_models: "claude-sonnet-5-6,claude-haiku-5-5"
      completions_models: "<modello Gemini>"
```

Le chiavi stanno nell'ambiente di Meridian: `ASTROLABE_ANTHROPIC_API_KEY` contiene la chiave, `ASTROLABE_COMPLETIONS_AUTHORIZATION` l'intero header, `Bearer <chiave>`.

`cartographer plugin vendor plugin --to <plugins_dir>` copia il plugin e stampa il digest. Ogni aggiornamento cambia il digest e richiede il riavvio di Meridian. Il codice che disegna il grafo nasce in Inset e viene copiato qui, perché ogni pagina carica soltanto i propri file.

## Criteri di accettazione

1. `cartographer plugin validate plugin` passa.
2. Sulla domanda «come funziona il throttling del login?», il focus contiene `wedding/decision-locmem-throttle` e `wedding/access-model`, e nessuna pagina di risparmione.
3. Dichiara di non sapere quando la KB non contiene la risposta.
4. Mentre Sextant aspetta il modello, il grafo già disegnato resta usabile e la pagina avvisa che gli altri plugin sono in attesa.
5. Risponde con un modello locale, con Claude e con Gemini, e si passa dall'uno all'altro senza riavviare.
6. Se Inset fallisce la risposta resta, e «Retry» ripete solo il grafo.
7. Con Ollama spento si può scegliere un modello cloud, e non succede mai da solo.
8. Ogni riga della tabella in [Focus](#focus) si comporta come descritto, con un modello finto.

La domanda sui tavoli del wedding diventa un test valido quando esisterà un concept dedicato.

## Da verificare durante lo sviluppo

Provato il 2026-12-23 su un Meridian 0.33.1 isolato, con un modello finto:

- `subgraph` chiamato da un altro plugin funziona.
- Una risposta del modello da 260 secondi arriva fino alla porta che la pagina usa nell'Atlas. La chiamata è partita da uno script: resta da provare la stessa attesa nel browser.

Provato lo stesso giorno con `gemma4:12b` su una scheda da 16 GB e la KB vera:

- Una domanda richiede da 3 a 6 secondi con il modello in memoria, circa 14 se va caricato.
- Il blocco del focus quasi sempre c'è. Le poche volte che manca valgono le citazioni nel testo.
- Con la prima versione del prompt, le domande senza risposta sbagliavano spesso: blocco mancante, pagine elencate lo stesso, segnaposto copiato come motivo. Con il prompt attuale, 31 risposte su 31 hanno dato `empty`, anche a metà conversazione.
- I motivi seguono quasi sempre la lingua della risposta: una volta sono usciti in francese. In una conversazione in italiano risponde in italiano anche a una domanda in inglese. Ripetere la regola accanto alla domanda non cambia nulla.

Restano da provare:

- Se il `num_ctx` predefinito (16.384) basta con una storia lunga.
- Quanto impiega il primo caricamento dopo un riavvio del computer.
- Se l'endpoint di Gemini accetta `max_tokens` e `response_format`: la sua documentazione non lo dice.
- Se uscire dalla pagina chiude davvero la connessione con il modello.

## Stato

La versione 0.1.0 è scritta e supera `plugin validate`. Astrolabe 0.4.0, la dipendenza che mancava, è sul `main` del suo repository. Il plugin è installato sul Meridian dell'utente dal 2026-12-23.

| Criterio | Stato |
|---|---|
| 1, 4, 6, 7, 8 | Soddisfatti con il modello finto |
| 2, 3 | Soddisfatti con `gemma4:12b` sulla KB vera |
| 5 | Soddisfatto in locale. Claude, Gemini e il passaggio tra i tre funzionano con il modello finto; mancano i provider veri |
