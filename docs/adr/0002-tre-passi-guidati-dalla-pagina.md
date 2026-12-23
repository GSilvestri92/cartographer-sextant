# Una domanda è tre chiamate guidate dalla pagina

La pagina chiama in sequenza «cerca», «rispondi» e «grafo», invece di un unico tool che fa tutto. Uno script di plugin non può mandare aggiornamenti a metà, e senza `try` un errore fa perdere anche il lavoro già riuscito. Con tre chiamate l'utente vede le pagine trovate mentre aspetta, riprova solo il passo fallito e ogni passo ha un proprio `call_timeout`.

## Consequences

- La ricerca e la risposta sono due tool distinti, senza un tool unico che le unisca.
- Tra un passo e l'altro il posto unico per gli script si libera, e gli altri plugin possono lavorare.
- Tra «cerca» e «rispondi» passano dalla pagina gli id, non i testi: un messaggio pesa al massimo 64 KiB. Le pagine si rileggono.
