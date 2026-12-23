# Sextant cerca e risponde da sé, sui modelli di astrolabe

Sextant ha un proprio ciclo di ricerca: scrive le ricerche con il modello, sceglie e legge le pagine, chiede la risposta e ne ricava il focus. Astrolabe parla con i modelli e Inset calcola il sottografo. Il codice della ricerca e i prompt vengono da [chatllm](https://github.com/elmassao/cartographer-chatllm), che il 2026-12-23 il proprietario ha [dichiarato deprecato](https://github.com/elmassao/cartographer-chatllm/issues/1#issuecomment-7992018042), invitandoci a portarli qui.

## Considered Options

- **Chiamare gli export di chatllm.** Era la scelta precedente (ADR 0001), per non avere un doppione di un ciclo mantenuto altrove. L'abbiamo abbandonata perché chatllm non riceve più funzioni e i due export che servivano non ci saranno.
- **Un fork di chatllm.** Un quarto plugin da fissare e mantenere, usato solo da Sextant.
- **Sextant autonomo, anche dai modelli.** Riscriverebbe i client dei provider e chiederebbe rete e chiavi.

## Consequences

- Sextant chiede `kb: read`, perché ora legge lui le pagine. Non chiede rete né variabili d'ambiente.
- I limiti della ricerca e della risposta sono impostazioni di Sextant.
- Una domanda usa solo il modello scelto nella pagina. Le impostazioni `planner_model` e `answer_model` di chatllm non ci sono: manderebbero il testo della KB a un modello che l'utente non ha scelto.
- I tre plugin vanno fissati sulla stessa KB.
- Ciò che manca nell'accesso ai modelli si aggiunge in astrolabe, e nel sottografo in Inset, con una PR. Sextant dichiara in `depends` la prima versione che lo contiene.
- L'avviso di licenza MIT di chatllm sta in `plugin/LICENSE-chatllm.txt` e viaggia con il plugin.
