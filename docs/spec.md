# Specifica di Sextant

Fonte: [proposta di requisito](https://claude.ai/artifact/9ByRPAXPsr88goqcyyA1bZ#0c2df610-74ea), letta il 2026-12-23. Le parti segnate **Verifica** vengono dal controllo fatto lo stesso giorno sulla documentazione di Cartographer 0.33.0, la versione installata, e sui repo citati.

Sextant risponde a una domanda leggendo la KB, cita i concept usati e ne disegna il sottografo. Il sestante fa il punto: da una domanda ricava dove sei sulla carta. La chiamata al modello parte da `server.star`, quindi la chiave non arriva mai al browser.

## Lavoro già esistente

**Verifica:** la proposta non tiene conto di due plugin pubblici con licenza MIT.

| Plugin | Cosa fa |
|---|---|
| [cartographer-astrolabe](https://github.com/elmassao/cartographer-astrolabe) 0.3.0 | Serve modelli agli altri plugin tramite `export` (`chat`, `generate`, `embed`, `models`), da Ollama o da un endpoint OpenAI Responses |
| [cartographer-chatllm](https://github.com/elmassao/cartographer-chatllm) 0.2.0 | Chat con la KB in una pagina dell'Atlas, basata su astrolabe |

Confronto con i requisiti, dalla lettura del codice (non provato in esecuzione):

| Requisito di Sextant | Già coperto? |
|---|---|
| Chat nell'Atlas, storia, scelta del modello | Sì, chatllm |
| Citazioni, «la KB non lo dice» | Sì, chatllm, tramite istruzioni al modello |
| Sola lettura | Sì, chatllm |
| Modelli locali con Ollama | Sì, astrolabe |
| Modo `context` | In gran parte: chatllm fa scrivere le ricerche al modello, poi legge le pagine da sé |
| `focus` scelto dal modello, con motivo | No: `sources` elenca tutte le pagine lette, non solo quelle usate |
| Sottografo della risposta e controllo a mano | No |
| Claude (Messages API) | No |
| Gemini, llama.cpp, LM Studio (chat completions) | No: astrolabe dichiara di non supportare quella API |
| Modo `tools` | No: astrolabe non ha tool calling |
| Indicazione locale o cloud | Solo in parte: è noto il backend, non dove si trova |
| Limite di token per domanda | No: chatllm limita pagine, caratteri e giri |

La parte davvero nuova è il legame tra risposta e grafo. Vedi la domanda aperta 1.

## Manifest proposto

Vale se Sextant parla da sé con i modelli. Appoggiandosi ad astrolabe, `net`, `env` e i profili si riducono o spariscono.

```yaml
schema: 2
name: sextant
version: 0.1.0
display_name: Sextant
description: Ask the KB; the answer cites its concepts and focuses the graph on them.
cartographer: ">=0.33.0"
depends: {inset: ">=0.1.0"}
components:
  server:
    sdk: {scripts: 1}
    permissions:
      kb: read
      net: [api.anthropic.com, api.openai.com, generativelanguage.googleapis.com, model.localhost, model.internal]
      net_private: [model.localhost, model.internal]
      operator_hosts: true
      env: [ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, SEXTANT_API_KEY]
  atlas:
    sdk: {page: 1}
settings:
  profiles: {type: string, description: "Model profiles, a JSON object by name.", default: "{}"}
  default_profile: {type: string, description: "Profile used first.", default: ""}
  max_steps: {type: int, description: "Model calls per question.", default: 6}
  max_tokens: {type: int, description: "Tokens per question, input and output.", default: 30000}
```

## Modelli supportati

Gli stessi due provider del Surveyor, con gli stessi nomi di campo.

| Provider | Copre | Come si raggiunge |
|---|---|---|
| `anthropic` | Claude, via Messages API | `api.anthropic.com`, con chiave |
| `openai` | OpenAI e ogni endpoint compatibile in cloud | L'host si aggiunge ad `allow_hosts` nel pin |
| `openai` | Ollama, llama.cpp, LiteLLM o LM Studio sullo stesso PC | `model.localhost`, qualsiasi porta |
| `openai` | Un server di modelli su un'altra macchina della rete | `model.internal`, associato al suo indirizzo nel file hosts |

Gemini passa dal provider `openai`, con `base_url` `https://generativelanguage.googleapis.com/v1beta/openai` e chiave in `GEMINI_API_KEY`.

I due nomi locali servono perché Cartographer rifiuta `localhost` e gli indirizzi IP nei permessi di un plugin. Se il PC non risolve già `model.localhost`, basta una riga nel file hosts. **Verifica:** il 2026-12-23 il PC di sviluppo non lo risolve, quindi la riga serve.

I modelli si dichiarano come **profili**, e la pagina mostra un selettore per cambiarli a ogni domanda:

```json
{
  "cloud": {"provider": "anthropic", "model": "<id>", "api_key_env": "ANTHROPIC_API_KEY"},
  "locale": {"provider": "openai", "model": "<id>", "base_url": "http://model.localhost:11434/v1", "mode": "context"}
}
```

## Tool chiamabili dalla pagina

| Tool | Riceve | Restituisce |
|---|---|---|
| `models` | Niente | Nome, provider e tipo (locale o cloud) dei profili, mai le chiavi |
| `ask` | `question`, `history`, `depth`, `profile` | `answer`, `focus` (id e motivo), `graph` da Inset, `usage` (token e passi) |

## Due modi di rispondere

Entrambi partono dai candidati di `graph_context` e finiscono con una risposta in JSON. Il campo `mode` del profilo sceglie come arrivarci:

- **`tools`** (default): il modello chiede le letture che gli servono tra `search`, `graph_context`, `concept_read` e `concept_list`, fino a `max_steps` o `max_tokens`.
- **`context`**: Sextant legge da sé i candidati e li passa al modello in una sola chiamata. È pensato per i modelli locali piccoli, che spesso usano male gli strumenti.

Sextant scarta poi dal `focus` gli id che non esistono e chiede il sottografo a Inset.

## Requisiti

1. **Focus scelto dal modello.** I risultati della ricerca non bastano. Per «come funziona il throttling del login?» tra i primi cinque c'è anche una pagina sugli investimenti di risparmione.
2. **Citazioni.** Ogni affermazione rimanda a un concept. Se la KB non ha la risposta, Sextant lo dice e non inventa.
3. **Sola lettura.** Il modello non vede strumenti di scrittura. Il testo dei concept è trattato come dato, non come istruzione.
4. **Destinazione visibile.** La pagina indica sempre se il profilo attivo è locale o cloud. Con uno locale il testo dei concept non esce dalla tua rete.
5. **Consumi visibili.** Ogni risposta mostra token e passi.
6. **Controllo a mano.** Dopo la risposta si possono fissare o togliere nodi e cambiare profondità, senza richiamare il modello.

## Vincoli accettati nella v1

- **Chiavi per istanza**, lette dall'ambiente di Meridian. Un profilo locale può non averne.
- **Niente streaming.** La risposta arriva intera, entro il `call_timeout` del pin (massimo 5 minuti).
- **Una domanda alla volta** per tutta l'istanza.
- **Niente abbonamenti.** Si usano API, non il login di Claude Code o Codex: un plugin non può avviare programmi.

**Verifica** su Cartographer 0.33.0:

- `ask` restituisce al massimo 1 MiB; un messaggio della pagina pesa al massimo 64 KiB, quindi la storia lunga va tagliata.
- `plugins.call` funziona solo se la dipendenza è fissata sulla stessa KB. Al massimo 4 chiamate annidate e 50 in tutto per domanda.
- Starlark non ha `try`: un errore del modello fa fallire tutta la chiamata.
- Ogni `http.request` verso un modello deve passare `timeout`: senza, si interrompe dopo 30 secondi. La durata massima della domanda è il `call_timeout` del pin.

Misure del 2026-12-23, su un Meridian 0.33.0 isolato e un finto modello lento:

| Risposta dopo | `timeout` | `call_timeout` | Esito |
|---|---|---|---|
| 40 s | assente | 5m | Interrotta a 30 s |
| 20 s | 10 | 5m | Interrotta a 10 s |
| 45 s | 120 | 5m | Riuscita |
| 130 s | 280 | 5m | Riuscita |
| 40 s | 120 | 20s | Interrotta a 20 s |

La documentazione di Cartographer indica invece 30 secondi come massimo per richiesta. Oltre i 130 secondi non è stato provato.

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
    allow_private_hosts: [model.localhost]   # solo per i modelli locali
    allow_insecure_http: true                # solo per i modelli locali senza https
    settings:
      default_profile: locale
      profiles: '{"locale": {"provider": "openai", "model": "<id>", "base_url": "http://model.localhost:11434/v1", "mode": "context"}}'
```

`cartographer plugin vendor plugin --to <plugins_dir>` copia il plugin e stampa il digest. Ogni aggiornamento cambia il digest e richiede il riavvio di Meridian. Il codice che disegna il grafo nasce in Inset e viene copiato qui, perché ogni pagina carica soltanto i propri file.

## Criteri di accettazione

1. `cartographer plugin validate plugin` passa.
2. Sulla domanda sul throttling, mette a fuoco `wedding/decision-locmem-throttle` e `wedding/access-model`, e nessuna pagina di risparmione.
3. Dichiara di non sapere quando la KB non contiene la risposta.
4. Mentre Sextant aspetta il modello, Inset continua a rispondere. **In discussione**, vedi la domanda aperta 2.
5. Risponde sia con un profilo cloud sia con uno locale, e si passa dall'uno all'altro senza riavviare.

La domanda sui tavoli del wedding diventa un test valido quando esisterà un concept dedicato.

## Stato

Secondo la proposta, un prototipo minimo supera `plugin validate`, ottiene il sottografo da Inset e raggiunge un endpoint OpenAI-compatible simulato. Il prototipo non è in questo repo. Restano da provare un modello reale e la pagina.

## Domande aperte

1. **Su cosa si costruisce?** Da decidere prima del codice:
   - **a.** Sextant usa astrolabe per i modelli e Inset per il grafo, e scrive solo `focus`, pagina e grafo. I provider mancanti si propongono ad astrolabe. È la strada consigliata: meno codice, niente chiavi né rete in Sextant.
   - **b.** Si contribuisce a chatllm aggiungendo `focus` e grafo, senza un plugin Sextant.
   - **c.** Sextant autonomo, come nella proposta: massimo controllo, ma riscrive ciò che esiste.
2. **Il criterio 4 resta?** La proposta dice una chiamata alla volta *per plugin*. La documentazione dice una alla volta *per processo*, per tutti i plugin insieme: durante una risposta Inset aspetta o fallisce con `busy`. Il criterio va tolto, o serve una modifica al core.
3. **Quale modello locale usare per primo, e con quale server?**
4. **Qual è la spesa massima al giorno sui profili cloud?** La v1 limita solo la singola domanda.
