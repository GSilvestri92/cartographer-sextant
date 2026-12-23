# Sextant unisce chatllm e Inset, senza un proprio ciclo di ricerca

Astrolabe parla con i modelli, chatllm cerca nella KB e risponde, Inset calcola il sottografo. Sextant chiama gli export di chatllm, poi `subgraph` di Inset, e mostra insieme risposta e grafo. Da astrolabe prende solo l'elenco dei modelli. Ciò che manca si aggiunge nel plugin a cui appartiene: siamo contributor sia di [astrolabe](https://github.com/elmassao/cartographer-astrolabe) sia di [chatllm](https://github.com/elmassao/cartographer-chatllm).

## Considered Options

- **Tutto in chatllm, senza Sextant.** Meno codice e una sola chat, ma chatllm si porterebbe dietro il grafo e il legame con Inset.
- **Sextant direttamente su astrolabe.** Avrebbe un ciclo di ricerca doppione di quello di chatllm.
- **Sextant autonomo.** Riscriverebbe i client dei provider e chiederebbe rete e chiavi.

## Consequences

- Sextant non chiede permessi di rete né variabili d'ambiente.
- I quattro plugin vanno fissati sulla stessa KB.
- Le modifiche ad astrolabe e chatllm entrano con una PR approvata dal proprietario. Sextant dichiara in `depends` la prima versione che le contiene.
- Il focus restituito da chatllm è un contratto tra chatllm e Sextant.
