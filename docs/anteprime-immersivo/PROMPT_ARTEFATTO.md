Crea un artefatto HTML (un solo file, in italiano) che sia il prototipo interattivo ad alta fedeltà della nuova esperienza "immersiva" di GymTrack, una PWA di allenamento in palestra. Deve avere la ricchezza visiva di una scena 3D spaziale viva (oggetti 3D, particelle in movimento, profondità, riflessi, salto iperspaziale), ma con il tono di un prodotto premium fatto da un vero studio di design: riferimenti Apple Fitness, Whoop, Linear, Tesla UI. Non un videogioco, e niente che sembri "fatto dall'AI".

## Scena 3D (Three.js, cdnjs, versione esatta e fissa)
- Canvas WebGL a tutto schermo dietro l'interfaccia, sempre vivo ma lento e calmo:
  - stelle su 3 strati con parallasse reale al movimento di mouse/giroscopio/scroll (spostamento massimo pochi pixel);
  - nebulosa a shader (fbm) che deriva lentissima, colori desaturati del tema;
  - polvere cosmica: particelle minuscole che fluttuano e reagiscono dolcemente al cursore (si scostano, poi tornano);
  - un corpo celeste in basso a destra, parzialmente fuori inquadratura: pianeta con atmosfera a bordo luminoso (rim light) e anello sottile di particelle, rotazione appena percettibile. Deve fare da orizzonte, non da protagonista.
- Bloom leggero (UnrealBloomPass) solo sui punti luce, mai sul testo.
- Oggetti 3D legati ai dati, non decorativi:
  - Home: "orbita della settimana", 7 piccoli satelliti su un'orbita inclinata attorno a un nucleo. I giorni completati sono accesi, oggi pulsa piano, quelli programmati sono contorni. Al passaggio del mouse si leggono giorno e seduta.
  - Progressi: emblema del rango 3D, un cristallo sfaccettato con materiale metallico/vetro del colore del tema (MeshPhysicalMaterial con transmission e clearcoat), rotazione lenta e riflessi che seguono il cursore. Attorno, un anello sottile mostra il progresso verso il rango successivo.
- Salto iperspaziale breve (circa 600 ms, stelle che si allungano in scie) solo nei passaggi chiave: avvio dell'allenamento e cambio di schermata principale. Mai in loop.
- Prestazioni: devicePixelRatio massimo 1,5 su mobile e 2 su desktop, meno particelle su mobile, pausa quando la pagina non è visibile. Se WebGL manca, usa un fallback CSS leggero (gradienti e stelle statiche).

## Interazione e particelle
- Scia "stella cadente" su cursore e trascinamento del dito, su un canvas 2D sopra l'interfaccia ma con pointer-events: none:
  - testa luminosa, coda affusolata che sfuma;
  - lunghezza e intensità proporzionali alla velocità;
  - nel colore accento del tema.
- Al click/tap, un piccolo impulso radiale (un anello più 5 brevi scie) di circa 400 ms, discreto.
- La scia non compare mai sopra input, campi numerici o slider, e si interrompe quando parte lo scroll (pointercancel). Listener passivi.
- Pannelli con inclinazione 3D al passaggio del mouse (massimo 4°), riflesso lucido che segue il cursore ed elementi interni su piani a profondità diverse (translateZ). Su touch: inclinazione leggera con giroscopio, se disponibile.
- Ingresso delle schermate: i pannelli si agganciano in sequenza (stagger di 60 ms, 400 ms, easing cubic-bezier(.16,1,.3,1)), senza rimbalzi.
- Micro-interazioni sui numeri: i valori scorrono solo quando cambiano davvero.
- Bottoni a gemma di vetro (riflesso superiore, bordo luminoso, pressione con leggero affondamento) solo per l'azione principale di ogni schermata. Gli altri bottoni sono sobri, con contorno sottile.
- prefers-reduced-motion: niente scia, niente salto, scena ferma. Restano solo profondità e riflessi statici.

## Schermate (navigazione interna: tab bar in basso su mobile, barra laterale su desktop)
Dati realistici, sempre coerenti tra loro. Utente Giacomo, 82 kg, martedì 1 dicembre, settimana 2 di 8, obiettivo 4 allenamenti a settimana.
1. **Home.** Data, saluto sobrio ("Buongiorno, Giacomo"), striscia della settimana L–D, orbita 3D della settimana. Punto focale: card "Oggi · Seduta A — Petto e spalle", 6 esercizi, 20 serie, circa 58 min, anteprima dei primi 3 esercizi (Panca piana 4×6–8 a 85 kg; Military press 3×8 a 45 kg; Croci ai cavi 3×12 a 15 kg) e bottone gemma "Inizia allenamento". Sotto: riga "Livello 14 · Avanzato II" con anello di progresso al 68% e la frase "Avanzato III: 2 allenamenti e 1 record". Poi volume della settimana 6.240 kg (+6%), costanza 9 settimane e ultimo record "Panca piana 87,5 kg × 6 · 24 novembre".
2. **Seduta** (modalità concentrazione: la scena si attenua, niente particelle sopra i contenuti). Testata "Seduta A · Petto e spalle", tempo trascorso, "3 di 20 serie", Termina. Esercizio "Panca piana" con miniatura, schede serie R1 ✓, S1 85×8, S2 85×7, S3 (attiva), S4. Riferimento "Settimana scorsa 85 kg × 6" e segnale "Possibile record". Campi grandi: Peso 87,5 kg con −2,5/+2,5 e Ripetizioni 6 (obiettivo 6–8) con −/+. Il numero del peso deve adattarsi alla colonna (container query units) e restare intero anche con 102,5 o 1000. Recupero 2:00 con anello timer. Bottone gemma "Registra serie". Registrando la serie parte un breve banner non bloccante "Nuovo record · Panca piana 87,5 kg × 6", con un lampo discreto sul cristallo e un suono.
3. **Progressi.** Periodo 4 sett. / 3 mesi / Anno. Emblema 3D del rango "Avanzato II · Livello 14" e quattro componenti con barre:
   - Costanza: 9 settimane di fila, 410 pt;
   - Volume: 412 t in totale, 206 pt;
   - Record personali: 23, 345 pt;
   - Forza relativa: panca 1,07 × peso corporeo, 290 pt.
   Poi il link "Come si calcolano livello e rango" (pannello con la formula trasparente e i criteri di ogni rango: Base, Regolare, Avanzato, Esperto, Élite, ciascuno I–III). Grafico del volume settimanale su 8 settimane (14.200 → 18.420 kg). Record personali con 1RM stimato: Panca 87,5×6 (101 kg); Squat 120×5 (139 kg); Stacco 145×4 (163 kg). Traguardi: "8 settimane costanti" e "Panca a peso corporeo" raggiunti; "Stacco 2 × peso corporeo" al 99%.
4. **Impostazioni.** Stile (Classico, Elegante, Rimodernizzato, Sportivo, Cronografo) e Palette (Blu, Viola, Nero, Bianco) con anteprime. Sezione "Esperienza immersiva": interruttore Effetti 3D, e sotto Sfondo spaziale, Particelle, Intensità (Sobria / Standard / Piena). Suoni: interruttore, volume, "Ascolta un esempio". Le opzioni funzionano davvero e cambiano la scena in tempo reale. "Sobria" dimezza particelle e movimento; "Piena" aggiunge densità e bloom.

## Temi (selettore sempre visibile in un piccolo pannello "Anteprima tema", modificano anche la scena 3D)
- **Elegante Bianco-oro (chiaro):**
  - fondo avorio #FAF6EE, superfici #FFFDF8, testi grafite #23211D;
  - oro come accento, non giallo: #9C7A2E per i testi, gemma #E6CD92 → #B48D45;
  - titoli in serif ad alto contrasto (Bodoni Moda), numeri tabulari;
  - la scena diventa luminosa e delicata: polvere dorata, costellazioni sottili con linee e nodi oro, nebulosa champagne, pianeta in avorio e oro opaco. Mai stelle bianche su bianco.
  - Card focale scura grafite con dettagli oro.
- **Classico Blu (scuro):** fondo #060A12, accento #6FA6FF, Inter, nebulosa blu desaturata.
- **Cronografo:** nero #0A0B0D, un solo accento arancio da cronometro #FF6A3D, numeri grandi in Archivo condensato (solo i numeri display), linee sottili da strumento di precisione, scena quasi monocroma.
- Contrasto WCAG AA verificato su testi e numeri in tutti i temi.

## Suoni (Web Audio, spenti di default, volume regolabile)
Un'unica famiglia timbrica: toni sinusoidali/triangolari filtrati passa-basso, durata inferiore a 150 ms, attacco morbido, volume basso. Suoni distinti per tap, interruttore, serie registrata, fine recupero, record personale e nuovo livello (accordo breve a due note, più ricco ma sobrio). Niente bip arcade e niente vibrazione.

## Momenti "wow" (solo questi)
Pannello demo discreto con tre bottoni: "Simula record", "Simula nuovo livello", "Avvia allenamento".
- Nuovo livello: il cristallo ruota di 180° con riflesso, l'anello si riempie, il numero scorre e compare un banner di 2,5 s. Niente coriandoli e niente schermate bloccanti.
- Avvia allenamento: salto iperspaziale breve verso la schermata Seduta.

## Design system (documentato in un commento in testa al CSS)
Token per spaziature su griglia 4/8, scala tipografica (11/13/15/17/22/34/56), raggi (6/10/14), elevazioni, colori semantici, durate (120/200/320/600 ms) ed easing. Icone SVG di un unico set, tratto 1,6, griglia 24. Aree di tocco di almeno 44 px, focus visibile, testi che non vengono mai troncati né sovrapposti (meglio andare a capo). Responsive: 390 px, tablet, desktop 1440.

## Da evitare (segni del "design da AI")
- Gradienti viola-blu e glow ovunque, vetro sfocato su ogni elemento.
- Card tutte uguali con angoli enormi.
- Emoji come icone, tutto centrato, più punti focali insieme.
- Testi da marketing ("Sblocca il tuo potenziale", "Pronto a spaccare?") e lessico da gioco (Comandante, missione, scudi, XP).
- Effetti senza scopo: ogni animazione deve orientare, confermare o collegare. Il resto dell'interfaccia resta calmo e preciso.
