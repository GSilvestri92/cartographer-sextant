# cartographer-sextant

Plugin per [Cartographer](https://github.com/BeppeTemp/cartographer): una chat che risponde dalla KB e mette a fuoco sul grafo i concept usati.

**Stato: 0.1.0**, scritta e provata con un modello finto. Per installarla servono le prossime versioni di astrolabe e chatllm, non ancora pubblicate.

## Documentazione

- [Specifica](docs/spec.md): requisiti, vincoli, criteri di accettazione e punti da verificare.
- [AGENTS.md](AGENTS.md): regole e comandi per gli agenti (`CLAUDE.md` lo importa).
- `docs/adr/` e `GLOSSARY.md`: decisioni e termini.

## Lavorare al progetto

Serve Cartographer 0.33.0 o successivo, e Node per i test: i comandi sono in [AGENTS.md](AGENTS.md). Le domande di progetto sono chiuse: le decisioni sono in `docs/adr/`, i termini in `GLOSSARY.md`. Se ne nascono altre, apri il repo in Claude Code e lancia `/grill-with-docs`. Restano i [punti da verificare durante lo sviluppo](docs/spec.md#da-verificare-durante-lo-sviluppo).

Le skill sono in `.claude/skills/`, da [mattpocock/skills](https://github.com/mattpocock/skills), fissate da `skills-lock.json`.

## Plugin collegati

Sextant dipende da tre plugin, divisi come spiega la [specifica](docs/spec.md#come-si-divide-il-lavoro):

- **Inset** (`cartographer-inset`) calcola il sottografo.
- [cartographer-astrolabe](https://github.com/elmassao/cartographer-astrolabe) parla con i modelli.
- [cartographer-chatllm](https://github.com/elmassao/cartographer-chatllm) cerca nella KB e risponde.

- **Almanac** (`cartographer-almanac`) è indipendente.

## Licenza

[MIT](LICENSE). I file in `plugin/page/vendor/` sono di Mike Bostock, con [licenza ISC](plugin/page/vendor/LICENSE.txt). Le skill in `.claude/skills/` seguono la licenza del loro repository.
