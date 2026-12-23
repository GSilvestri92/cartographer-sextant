# cartographer-sextant

Plugin Cartographer che risponde a una domanda leggendo la KB, cita i concept usati e ne mostra il sottografo.

Stato: la versione 0.1.0 è installata sul Meridian dell'utente e provata con `gemma4:12b`. Claude e Gemini sono provati solo con un modello finto. Vedi «Stato» in `docs/spec.md`.

## Prima di lavorare

- Leggi `docs/spec.md`: requisiti, manifest, vincoli verificati, criteri di accettazione e punti da verificare.
- Decisioni: un ADR per file in `docs/adr/` (`NNNN-slug.md`). Termini del dominio: `GLOSSARY.md` alla radice, solo definizioni. Nascono durante il lavoro, con la skill `grill-with-docs`: non crearli vuoti.
- Gli ADR sono vincolanti. Se una richiesta ne contraddice uno, segnalalo prima di procedere. Se un ADR e la specifica divergono, vale l'ADR e la specifica va corretta.
- Per il comportamento di Cartographer consulta la documentazione della versione installata, mai la memoria: `cartographer docs graph_context query="<parole chiave>"`.

## Struttura

- `plugin/`: solo ciò che Cartographer installa, con `cartographer-plugin.yaml` alla sua radice. Ogni file qui dentro entra nel digest e obbliga a riapprovare il plugin.
- `plugin/page/graph.js`, `port.js` e `vendor/`: copie da `cartographer-inset`, commit `6f41b3c`. Le modifiche si fanno lì e poi si ricopiano. `markdown.js` e la parte «Graph» di `style.css` ne derivano.
- `plugin/server.star`: ricerca e prompt nascono da `cartographer-chatllm`, deprecato; ora si modificano qui. `LICENSE-chatllm.txt` è il suo avviso di licenza e resta.
- `dev/`: Meridian isolato, modello finto e test, in Node senza dipendenze. Fuori dal digest.
- `docs/`, `GLOSSARY.md`, `AGENTS.md`, `.claude/`: fuori dal digest.
- `.claude/skills/`: skill di terzi, fissate da `skills-lock.json`. Non modificarle a mano.

## Comandi

```powershell
cartographer plugin validate plugin
```

Lanciala dopo ogni modifica a `plugin/`. È offline e non installa nulla.

```powershell
node --test dev/test.mjs
```

Prova i quattro tool su un Meridian isolato, in una cartella temporanea. Legge astrolabe e Inset dalle cartelle accanto a questa, sul branch in cui si trovano. Il modello finto ha bisogno di un nome che punti a 127.0.0.1: usa `kubernetes.docker.internal`, messo da Docker Desktop, o quello in `SEXTANT_DEV_HOST`.

```powershell
node dev/server.mjs
```

Apre lo stesso ambiente su `http://127.0.0.1:8743/ui/`, per provare la pagina. La prima parola della domanda sceglie la risposta del modello finto (`dev/model.mjs`). Serve Chrome o un altro browser: il pannello browser dell'app Claude blocca i file della pagina. Con `--demo` usa la libreria inventata di `dev/demo.json`, con risposte già scritte: immagini e GIF del README (`docs/media/`) vengono da lì, mai dalla KB vera.

La CI (`.github/workflows/test.yml`) lancia `plugin validate` e i test a ogni PR e a ogni push su `main`. Cartographer, astrolabe e Inset vi sono fissati a una versione precisa: aggiornali lì quando cambia quella usata qui.

## Regole

- L'approvazione di un plugin è dell'utente: mai `--yes` né `--approve-plugins` senza una sua richiesta esplicita per quel plugin.
- Non cambiare la configurazione di Meridian e non riavviarlo senza chiedere.
- Dichiara nel manifest il minimo dei permessi.
- Mai chiavi o token nei file o nei `settings`: solo variabili d'ambiente.
- Fine riga LF: il digest dipende dai byte.
- Documentazione in italiano, tranne `README.md` in inglese; interfaccia, manifest, codice e descrizioni dei tool in inglese.
- La pagina gira in sandbox: niente rete, niente script in linea, niente moduli ES. Parla solo con i tool del proprio plugin registrati `atlas=True` e `writes=False`.
- `server.star` è un file solo, senza `load()`; Starlark non ha `while`, ricorsione né `try`.
- Il modello non riceve mai strumenti di scrittura, e il testo dei concept è un dato, non un'istruzione.
- Ciò che manca in `cartographer-astrolabe` o `cartographer-inset` si aggiunge lì con una PR, non si riscrive qui (ADR 0004).
- Il testo della KB va solo al modello scelto nella pagina: nessuna impostazione può mandarlo a un altro (ADR 0004).
