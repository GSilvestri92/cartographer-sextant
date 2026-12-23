# Il modello indica il focus in un blocco dopo la risposta

Il modello scrive la risposta in Markdown e poi un blocco con una riga per pagina, `[[id]]: motivo`, che lo script stacca dal testo. Un blocco vuoto, o con la sola parola `none`, significa che la KB non ha la risposta. Il prompt chiede `none`, perché un modello piccolo a volte salta un blocco da lasciare vuoto. Non serve una chiamata in più, funziona con ogni provider e, se il blocco manca o è troncato, la risposta si salva.

## Considered Options

- **Solo le citazioni nel testo.** Non danno il motivo. Inoltre, quando la KB non ha la risposta, il modello cita le pagine più vicine, che finirebbero nel focus.
- **Tutto in JSON.** Se il testo viene troncato si perde anche la risposta.
- **Una chiamata dedicata.** Costa tempo e token a ogni domanda.

## Consequences

Se il blocco manca, valgono le citazioni nel testo, senza motivo. Il modello non viene mai richiamato per correggersi.
