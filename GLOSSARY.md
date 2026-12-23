# Sextant

Sextant risponde a una domanda leggendo una KB e mostra la risposta insieme alla parte del grafo su cui si basa.

## Language

**Focus**:
Le pagine su cui il modello dichiara di aver basato la risposta, ognuna con il suo motivo. Sono i seed iniziali del grafo in Inset.
_Avoid_: fonti, risultati

**Pagina letta**:
Una pagina data al modello per rispondere. Può non entrare nel focus.
_Avoid_: fonte, candidato

**Citazione**:
Un rimando a una pagina dentro il testo della risposta.
_Avoid_: riferimento, link

**Motivo**:
La frase con cui il modello spiega perché una pagina è nel focus.
_Avoid_: spiegazione, punteggio

**Passo**:
Una delle tre parti di una domanda: cerca, rispondi, grafo.
_Avoid_: giro, fase, chiamata al modello

**Destinazione**:
Dove va il testo delle pagine lette: locale, se resta nella tua rete, o cloud. La dichiara chi configura il modello.
_Avoid_: provider, backend
