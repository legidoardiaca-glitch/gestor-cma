/* =====================================================================
   Capítols de l'informe final (índex aprovat de 17 capítols).
   Cada capítol retorna blocs. Les xifres passen per V()/N() perquè la
   persona que redacta les pugui editar i que la resta es recalculi.
   Les xifres "pending" són valors del 1r semestre que cal actualitzar a mà.
   ===================================================================== */

const n = (value) => Math.round(Number(value) || 0).toLocaleString("ca-ES");
const eur = (value) => `${Math.round(Number(value) || 0).toLocaleString("ca-ES")} €`;
const pct = (part, total) => (total ? `${((part / total) * 100).toLocaleString("ca-ES", { maximumFractionDigits: 1 })}%` : "—");
const pctNum = (part, total) => (total ? (part / total) * 100 : 0);

// Xifres de l'informe semestral (tall a 30 de juny), per comparar.
export const SEMESTRAL = {
  participants: 150638,
  activitats: 971,
  propostes: 306,
  inscripcions: 4069,
  execucio: 7177207,
  patrocini: 525000,
  voluntaris: 501,
  visitantsWeb: 227000,
  seguidorsInstagram: 24230,
  notesPremsa: 20,
};

const SEUS = [
  ["Febrer", "Eixample", "Fort Pienc"],
  ["Març", "Les Corts", "Centre cívic Joan Oliver «Pere Quart»"],
  ["Abril", "Sants-Montjuïc", "La Lleialtat Santsenca"],
  ["Maig", "Nou Barris", "Antic Institut Mental de la Santa Creu"],
  ["Juny", "Horta-Guinardó", "Casa de les Altures"],
  ["Juliol", "Sant Martí", "Oliva Artés. Museu d'Història de Barcelona"],
  ["Setembre", "Sarrià-Sant Gervasi", "Dipòsit d'aigües del Rei Martí"],
  ["Octubre", "Sant Andreu", "Canòdrom"],
  ["Novembre", "Gràcia", "Seu del Districte de Gràcia"],
  ["Desembre", "Ciutat Vella", "El Born. Museu d'Història de Barcelona"],
];

const MURS = [
  ["Ciutat Vella", "Placeta Martina Castells", "Intramuros", "Núria Rodríguez i Molina (ES)"],
  ["Eixample", "Carretera Antiga d'Horta / c. de Nàpols 101", "Hanging Gardens", "Sofia Romeo Gurrea-Nozaleda (ES)"],
  ["Sants-Montjuïc", "Jardins Francesc Masclans", "The Golden Gateway", "José Lacruz (ES)"],
  ["Les Corts", "Lluçà", "Living Threshold", "Carlos Montero Pérez, Xavier Granados Esteve (ES)"],
  ["Sarrià-Sant Gervasi", "Jardins de Marià Manent", "Azure — Where the City Walls Blossom", "Teodora Todoranova, Nino Mgeledze"],
  ["Gràcia", "Jardins Caterina Albert", "Eixamplant", "Óscar Segovia Castillo, Alan Ferrando Sheerer, Iván Lozano Benítez (ES)"],
  ["Horta-Guinardó", "Pantà de Tremp", "Terraplén", "Renato Righi, Pedro Escoriza Torralbo (IT)"],
  ["Nou Barris", "Placeta de Charlot", "Safareig", "Diego Costanzo, Agustina Coulleri (AR)"],
  ["Sant Andreu", "Placeta de Grau", "The Naked", "Dániel Hartvig, Dávid Kálna (HU)"],
  ["Sant Martí", "Parc de la Sagrera", "Mundo Circundante", "Ralph Tomas Bravo Nieto (AR)"],
];

const PATROCINADORS = [
  ["1r nivell", "HP (principal)", "60.000 €", "120.000 €", "180.000 €"],
  ["2n nivell", "Cellnex (oficial)", "80.000 €", "0 €", "80.000 €"],
  ["2n nivell", "Velux (oficial)", "80.000 €", "0 €", "80.000 €"],
  ["2n nivell", "iGuzzini (oficial)", "48.000 €", "32.000 €", "80.000 €"],
  ["3r nivell", "Molins", "25.000 €", "0 €", "25.000 €"],
  ["3r nivell", "Simon", "25.000 €", "0 €", "25.000 €"],
  ["3r nivell", "USM", "12.500 €", "12.500 €", "25.000 €"],
  ["3r nivell", "Fundación ONCE", "0 €", "30.000 €", "30.000 €"],
  ["TOTAL", "", "330.500 €", "194.500 €", "525.000 €"],
];

function todo(id, text) {
  return { t: "callout", id, tone: "todo", title: "Pendent d'omplir", text };
}

function itemsOf(list, limit) {
  return (list || []).slice(0, limit || list?.length || 0).map((item) => ({ label: item.label, value: item.value }));
}

export function buildInformeChapters({ facts, V, N }) {
  const P = facts.passis;
  const PA = facts.participacio;
  const I = facts.inscripcions;
  const PR = facts.premsa;
  const F = facts.finances;

  // Xifres base (editables) que fan servir diversos capítols
  const participants = N("base.participants", PA.total);
  const activitats = N("base.activitats", P.total);
  const propostes = N("base.propostes", P.propostes);
  const espais = N("base.espais", P.espais);
  const noticies = N("base.noticies", PR.noticies);
  const inscrConfirmades = N("base.inscripcions", I.confirmades);

  const chapters = [];

  /* 1. Context i abast */
  chapters.push({
    id: "cap1",
    number: 1,
    title: "Context i abast de l'informe",
    subtitle: "Mirada 2024–2026: origen i designació · Objectius · Dades destacades · Entitats i equips implicats · Estratègia «10 mesos, 10 districtes» · Programa accessible i divers",
    source: "mix",
    blocks: [
      { t: "h1", id: "cap1", number: 1, text: "Context i abast de l'informe" },
      {
        t: "p",
        id: "cap1.intro",
        text:
          "Hi ha ciutats que es miren a si mateixes de tant en tant, i n'hi ha que decideixen fer-ho amb tota la ciutadania mirant alhora. Barcelona 2026, Capital Mundial de l'Arquitectura, ha estat una invitació oberta a redescobrir la ciutat que habitem, a entendre per què els carrers, els edificis, els parcs i els mercats són com són, i a imaginar col·lectivament com poden ser demà. Aquest informe tanca el cicle complet de la Capitalitat, del 12 de febrer al 13 de desembre de 2026, amb tall de dades a 31 de desembre.",
      },
      { t: "h2", id: "cap1.h.origen", text: "Mirada 2024–2026: origen i designació" },
      {
        t: "p",
        id: "cap1.origen",
        text:
          "L'origen de la Capitalitat es remunta al 2021, quan la UNESCO i la Unió Internacional d'Arquitectes (UIA) van designar Barcelona com a seu del Congrés Mundial de la UIA, una distinció que converteix la ciutat en Capital Mundial de l'Arquitectura per a l'any en què se celebra el congrés. El Congrés Mundial UIA es va celebrar del 28 de juny al 2 de juliol de 2026, i la Capitalitat va ser presentada internacionalment a Mondiacult (UNESCO) del 29 de setembre a l'1 d'octubre de 2025.",
      },
      { t: "h2", id: "cap1.h.objectius", text: "Objectius" },
      {
        t: "list",
        id: "cap1.objectius",
        items: [
          "Divulgar els valors i la capacitat transformadora de l'arquitectura, l'urbanisme i el paisatgisme a la ciutadania.",
          "Promoure el patrimoni arquitectònic històric i contemporani, i projectar l'arquitectura catalana arreu del món.",
          "Impulsar un esdeveniment coral i obert, amb la col·laboració de tota la comunitat —institucions, escoles i professionals— i amb la participació activa de la ciutadania.",
          "Deixar un llegat material i immaterial a la ciutat més enllà del 2026.",
        ],
      },
      { t: "h2", id: "cap1.h.dades", text: "Dades destacades" },
      {
        t: "kpis",
        id: "cap1.kpis",
        items: [
          { id: "cap1.dies", value: P.dies, label: "dies amb programació" },
          { id: "base.espais", value: P.espais, label: "espais" },
          { id: "base.activitats", value: P.total, label: "activitats", prev: SEMESTRAL.activitats },
          { id: "cap1.districtes", value: P.districtesAmbActivitat, label: "districtes" },
          { id: "base.participants", value: PA.total, label: "participants totals", prev: SEMESTRAL.participants },
        ],
      },
      {
        t: "note",
        id: "cap1.kpis.note",
        text: `activitats = sessions publicades al Gestor de programació, sense les cancel·lades; espais = espais diferents amb almenys una activitat; participants = participació total del full de Capitalitat (xifres oficials). Dades a ${facts.dataLabel}.`,
      },
      { t: "h2", id: "cap1.h.entitats", text: "Entitats i equips implicats" },
      {
        t: "p",
        id: "cap1.entitats",
        text:
          "Darrere del programa hi ha una xarxa d'aproximadament 170 entitats entre administracions, museus, escoles, col·legis professionals, institucions culturals i empreses. Socis estratègics: FAD/ArquinFAD, COAC, 48H Open House Barcelona, Construmat i CATEB, juntament amb una vintena d'escoles i universitats sòcies acadèmiques, els deu districtes de la ciutat i els principals equipaments museístics de Barcelona.",
      },
      { t: "h2", id: "cap1.h.estrategia", text: "Estratègia «10 mesos, 10 districtes»" },
      {
        t: "p",
        id: "cap1.estrategia",
        text:
          "La programació s'ha articulat sota el lema «deu mesos, deu districtes, deu seus»: cada mes, un districte diferent ha estat l'espai de referència de la Capitalitat, per donar visibilitat a la diversitat urbana i social de Barcelona més enllà dels circuits habituals del centre.",
      },
      { t: "table", id: "cap1.seus", head: ["Mes", "Districte capital", "Seu de referència"], rows: SEUS, manual: true },
      { t: "h3", id: "cap1.h.mes", text: "Activitats per mes i tipologia" },
      {
        t: "table",
        id: "cap1.mesTipologia",
        head: ["Mes", "Exposicions", "Debats i conferències", "Rutes i visites", "Cultura contemporània", "Tallers i educació", "Total"],
        align: ["l", "r", "r", "r", "r", "r", "r"],
        rows: P.perFamiliaMes,
        totalRow: true,
      },
      { t: "note", id: "cap1.mesTipologia.note", text: "activitats (sessions) per mes d'inici i família de programació, segons la categoria de cada activitat al Gestor. Les activitats «des de casa» s'assignen a la seva família principal." },
      { t: "h2", id: "cap1.h.accessible", text: "Programa accessible i divers" },
      {
        t: "p",
        id: "cap1.accessible",
        text: `Un dels compromisos transversals de la Capitalitat ha estat l'accessibilitat universal, amb l'assessorament de l'Institut Municipal de Persones amb Discapacitat. Al tancament, el ${pct(P.access.anyCount, P.total)} de les activitats incorporaven almenys una mesura d'accessibilitat (vegeu el capítol 13).`,
      },
    ],
  });

  /* 2. Eines de treball i indicadors */
  chapters.push({
    id: "cap2",
    number: 2,
    title: "Eines de treball i indicadors",
    source: "mix",
    blocks: [
      { t: "h1", id: "cap2", number: 2, text: "Eines de treball i indicadors" },
      {
        t: "p",
        id: "cap2.intro",
        text:
          "Les xifres d'aquest informe provenen de les eines internes de gestió de la Capitalitat, connectades entre si al Gestor CMA. Cada capítol indica la seva font i la data de tall a la nota de metodologia corresponent.",
      },
      {
        t: "table",
        id: "cap2.fonts",
        head: ["Eina", "Què mesura", "Capítols"],
        manual: true,
        rows: [
          ["Gestor de programació (full de Capitalitat)", "Activitats, propostes, espais, districtes, accessibilitat, idiomes", "1, 3, 4, 13"],
          ["Full de Capitalitat · Participació", "Participació total oficial, per origen i per format", "3, 4, 11"],
          ["Eina d'inscripcions web (exportació anonimitzada)", "Inscripcions, persones úniques, procedència i perfil del públic", "4, 12"],
          ["App de clipping", "Notícies, valor publicitari, audiència i mitjans", "6"],
          ["Pressupost (Gestor CMA)", "Cost per proposta, modalitat i tipologia", "14"],
          ["Plausible Analytics", "Trànsit al web oficial", "8"],
          ["Metricool", "Xarxes socials", "7"],
          ["Enquestes de satisfacció", "Valoració d'agents, ciutadania i voluntariat", "15, 16, 17"],
        ],
      },
      {
        t: "note",
        id: "cap2.note",
        text: `dades llegides en directe al Gestor CMA el ${facts.dataLabel}. Les activitats marcades com a cancel·lades al full de Capitalitat no compten en cap indicador. Les inscripcions anònimes de l'eina web s'exclouen.`,
      },
    ],
  });

  /* 3. Resum executiu */
  const execucio = N("cap14.tancament", null);
  chapters.push({
    id: "cap3",
    number: 3,
    title: "Resum executiu",
    source: "auto",
    blocks: [
      { t: "h1", id: "cap3", number: 3, text: "Resum executiu" },
      {
        t: "p",
        id: "cap3.intro",
        text: `La Capitalitat tanca el 2026 amb ${n(participants)} participants, ${n(activitats)} activitats de ${n(propostes)} propostes en ${n(espais)} espais dels deu districtes de la ciutat i de ${P.municipisFora || "diversos"} municipis de fora de Barcelona. El programa ha generat ${n(noticies)} notícies als mitjans i ${n(inscrConfirmades)} inscripcions confirmades a l'eina web.`,
      },
      {
        t: "kpis",
        id: "cap3.kpis1",
        items: [
          { id: "base.participants", value: PA.total, label: "Participants totals", prev: SEMESTRAL.participants },
          { id: "base.activitats", value: P.total, label: "Activitats", prev: SEMESTRAL.activitats },
          { id: "base.propostes", value: P.propostes, label: "Propostes", prev: SEMESTRAL.propostes },
          { id: "base.espais", value: P.espais, label: "Espais" },
        ],
      },
      {
        t: "kpis",
        id: "cap3.kpis2",
        offset: 1,
        items: [
          { id: "base.noticies", value: PR.noticies, label: "Notícies als mitjans" },
          { id: "cap3.valor", value: PR.valor, label: "Valor publicitari", fmt: "eur" },
          { id: "base.inscripcions", value: I.confirmades, label: "Inscripcions confirmades", prev: SEMESTRAL.inscripcions },
          { id: "cap12.persones", value: I.persones, label: "Persones úniques inscrites" },
        ],
      },
      {
        t: "kpis",
        id: "cap3.kpis3",
        items: [
          { id: "cap14.tancament", value: null, label: "Execució pressupostària", fmt: "eur", prev: SEMESTRAL.execucio, pending: true },
          { id: "cap9.total", value: SEMESTRAL.patrocini, label: "Patrocini captat", fmt: "eur", prev: SEMESTRAL.patrocini, pending: true },
          { id: "cap10.inscrites", value: SEMESTRAL.voluntaris, label: "Persones voluntàries", prev: SEMESTRAL.voluntaris, pending: true },
          { id: "cap8.visitants", value: SEMESTRAL.visitantsWeb, label: "Visitants únics al web", prev: SEMESTRAL.visitantsWeb, pending: true },
        ],
      },
      {
        t: "callout",
        id: "cap3.criteri",
        title: "Criteri d'abast d'aquest informe",
        text: `Aquest informe recull el cicle complet de la Capitalitat (febrer–desembre 2026) amb tall de dades a 31 de desembre. Al costat de cada xifra principal s'indica el valor del primer semestre (1S, tall a 30 de juny) per facilitar la lectura de l'evolució.${execucio ? "" : " Les xifres amb vora groga en mode edició són dades del semestre que cal actualitzar."}`,
      },
    ],
  });

  /* 4. Participació */
  const origenItems = (PA.origen || []).map((item) => ({ label: item.label, value: item.value }));
  const formatItems = (PA.formats || []).map((item) => ({ label: item.label, value: item.value }));
  chapters.push({
    id: "cap4",
    number: 4,
    title: "Participació",
    subtitle: "Persones participants · Desplegament territorial · Seus de la Capitalitat · Espais amb més activitats · Activitats amb més públic confirmat · Activitats des de casa i enllaços",
    source: "auto",
    blocks: [
      { t: "h1", id: "cap4", number: 4, text: "Participació" },
      {
        t: "p",
        id: "cap4.intro",
        text: "Si hi ha un indicador que resumeix l'èxit d'una capitalitat pensada per a la ciutadania, és aquest: quantes persones hi han participat, de quina manera, des d'on venen i cap a on es mouen dins la ciutat per fer-ho.",
      },
      { t: "h2", id: "cap4.h.persones", text: "4.1 Persones participants" },
      {
        t: "kpis",
        id: "cap4.kpis",
        items: [
          { id: "base.participants", value: PA.total, label: "Participació total", prev: SEMESTRAL.participants },
          { id: "cap4.propostesAmbDades", value: PA.propostesAmbDades, label: `Propostes amb dades${PA.propostesTotal ? ` (de ${n(PA.propostesTotal)})` : ""}` },
          { id: "base.inscripcions", value: I.confirmades, label: "Inscripcions confirmades" },
          { id: "cap12.persones", value: I.persones, label: "Persones úniques inscrites" },
        ],
      },
      { t: "bars", id: "cap4.origen", title: "Participació segons l'origen de la dada", items: origenItems },
      { t: "bars", id: "cap4.formats", title: "Participació per format", items: formatItems },
      {
        t: "note",
        id: "cap4.participacio.note",
        text: `participació total del full de Capitalitat (pestanya PARTICIPACIÓ), una sola font per proposta. ${PA.status === "ready" ? "" : "Atenció: no s'han pogut llegir les xifres oficials en el moment de generar l'informe."}`,
      },
      { t: "h2", id: "cap4.h.territori", text: "4.2 Desplegament territorial" },
      {
        t: "p",
        id: "cap4.territori",
        text: `Les activitats s'han repartit pels deu districtes de la ciutat i ${n(P.foraBcn)} activitats s'han fet fora de Barcelona o en línia. El districte amb més activitats ha estat ${P.perDistricte[0]?.label || "—"} (${n(P.perDistricte[0]?.value)}).`,
      },
      { t: "bars", id: "cap4.districtes", title: "Activitats per districte", items: itemsOf(P.perDistricte) },
      { t: "note", id: "cap4.districtes.note", text: `activitats (sessions) per districte on té lloc l'activitat; total ${n(P.perDistricte.reduce((s, i) => s + i.value, 0))}.` },
      { t: "h2", id: "cap4.h.seus", text: "4.3 Seus de la Capitalitat" },
      {
        t: "table",
        id: "cap4.seus",
        head: ["Mes", "Districte capital", "Seu", "Activitats al districte (tot l'any)"],
        align: ["l", "l", "l", "r"],
        rows: SEUS.map(([mes, districte, seu]) => [mes, districte, seu, n(P.perDistricte.find((item) => item.label === districte)?.value)]),
      },
      { t: "h2", id: "cap4.h.espais", text: "4.4 Espais amb més activitats" },
      {
        t: "table",
        id: "cap4.espais",
        head: ["#", "Espai", "Districte", "Activitats"],
        align: ["l", "l", "l", "r"],
        rows: P.topEspais.slice(0, 15).map((item, i) => [String(i + 1), item.label, item.districte || "—", n(item.value)]),
      },
      { t: "h2", id: "cap4.h.public", text: "4.5 Activitats amb més públic confirmat" },
      {
        t: "table",
        id: "cap4.topActivitats",
        head: ["#", "Activitat", "Tipologia", "Inscripcions confirmades"],
        align: ["l", "l", "l", "r"],
        rows: I.topActivitats.slice(0, 15).map((item, i) => [String(i + 1), item.label, item.categoria || "—", n(item.value)]),
      },
      { t: "note", id: "cap4.topActivitats.note", text: "inscripcions confirmades o promocionades a l'eina web per activitat, sense comptar les cancel·lades ni la llista d'espera. Les activitats d'accés lliure sense inscripció no hi apareixen." },
      { t: "h2", id: "cap4.h.casa", text: "4.6 Activitats des de casa i enllaços" },
      {
        t: "kpis",
        id: "cap4.casa.kpis",
        items: [
          { id: "cap4.casa.activitats", value: P.desDeCasa.length, label: "Activitats des de casa" },
          { id: "cap4.casa.participants", value: PA.desDeCasa, label: "Participació des de casa" },
        ],
      },
      {
        t: "table",
        id: "cap4.casa",
        head: ["Activitat", "Data", "Enllaç"],
        compact: true,
        rows: P.desDeCasa.map((item) => [item.titol, item.data, item.enllac || "—"]),
      },
    ],
  });

  /* 5. Llegat */
  chapters.push({
    id: "cap5",
    number: 5,
    title: "Llegat",
    subtitle: "Mitgeres: procés 2024–2026, calendari d'obres i fotografies actuals · Casa de l'Arquitectura",
    source: "manual",
    blocks: [
      { t: "h1", id: "cap5", number: 5, text: "Llegat" },
      { t: "h2", id: "cap5.h.mitgeres", text: "5.1 Mitgeres: procés 2024–2026" },
      {
        t: "p",
        id: "cap5.mitgeres",
        text:
          "El concurs internacional d'idees per a joves arquitectes, impulsat per la Fundació Mies van der Rohe i l'Ajuntament de Barcelona, va seleccionar 10 propostes guanyadores —una per districte— per transformar 10 mitgeres de la ciutat en un llegat material durador.",
      },
      {
        t: "kpis",
        id: "cap5.kpis",
        items: [
          { id: "cap5.propostes", value: 439, label: "Propostes rebudes" },
          { id: "cap5.paisos", value: 51, label: "Països participants" },
          { id: "cap5.valides", value: 338, label: "Propostes vàlides" },
          { id: "cap5.premis", value: 52500, label: "Premis (10 murs)", fmt: "eur" },
        ],
      },
      { t: "table", id: "cap5.murs", head: ["Districte", "Emplaçament", "Projecte guanyador", "Autoria"], rows: MURS, manual: true },
      { t: "h3", id: "cap5.h.calendari", text: "Calendari d'obres" },
      {
        t: "table",
        id: "cap5.obres",
        head: ["Districte", "Inici d'obres", "Final d'obres", "Estat a 31/12"],
        manual: true,
        rows: MURS.map(([districte]) => [districte, "", "", ""]),
      },
      todo("cap5.fotos", "Afegir les fotografies actuals de cada mitgera (estat a 31 de desembre). Es poden inserir directament al document Word / Google Docs exportat."),
      { t: "h2", id: "cap5.h.casa", text: "5.2 Casa de l'Arquitectura" },
      {
        t: "p",
        id: "cap5.casa",
        text:
          "Situada al carrer del Rosselló 87, a l'interior d'una illa de l'Eixample, la Casa de l'Arquitectura ocupa l'antiga seu de l'Editorial Gustavo Gili, un dels edificis més significatius de l'arquitectura racionalista catalana. Durant la Capitalitat ha estat l'espai amb més activitats del programa i acull la Maqueta Pla de Barcelona 2026-2035, un dels llegats físics de la Capitalitat.",
      },
      {
        t: "kpis",
        id: "cap5.casa.kpis",
        items: [
          { id: "cap5.casa.activitats", value: P.topEspais.find((item) => /casa de l.arquitectura/i.test(item.label))?.value || 0, label: "Activitats a la Casa de l'Arquitectura" },
          { id: "cap5.maqueta.m2", value: "84 m²", label: "Superfície de la maqueta" },
          { id: "cap5.maqueta.escala", value: "1/1.500", label: "Escala" },
        ],
      },
    ],
  });

  /* 6. Comunicació */
  chapters.push({
    id: "cap6",
    number: 6,
    title: "Comunicació",
    source: "mix",
    blocks: [
      { t: "h1", id: "cap6", number: 6, text: "Comunicació" },
      {
        t: "p",
        id: "cap6.intro",
        text: `Al llarg de la Capitalitat, la campanya de comunicació ha generat ${n(noticies)} notícies classificades als reculls de premsa, amb un valor publicitari estimat de ${eur(V("cap3.valor", PR.valor))} i una audiència acumulada de ${n(PR.abast)} persones.`,
      },
      {
        t: "kpis",
        id: "cap6.kpis",
        items: [
          { id: "base.noticies", value: PR.noticies, label: "Notícies" },
          { id: "cap3.valor", value: PR.valor, label: "Valor publicitari", fmt: "eur" },
          { id: "cap6.abast", value: PR.abast, label: "Audiència acumulada" },
          { id: "cap6.mitjans", value: PR.mitjans, label: "Mitjans diferents" },
        ],
      },
      {
        t: "kpis",
        id: "cap6.kpis.manual",
        offset: 1,
        items: [
          { id: "cap6.notes", value: SEMESTRAL.notesPremsa, label: "Notes de premsa", prev: SEMESTRAL.notesPremsa, pending: true },
          { id: "cap6.rodes", value: 9, label: "Rodes de premsa", prev: 9, pending: true },
          { id: "cap6.butlletins", value: 20, label: "Butlletins enviats", prev: 20, pending: true },
          { id: "cap6.subscriptors", value: 5644, label: "Subscriptors al butlletí", prev: 5644, pending: true },
        ],
      },
      { t: "bars", id: "cap6.tipus", title: "Notícies per tipus de mitjà", items: itemsOf(PR.perTipus) },
      { t: "bars", id: "cap6.campanyes", title: "Notícies per campanya", items: itemsOf(PR.perCampanya, 10) },
      {
        t: "table",
        id: "cap6.mitjans.taula",
        head: ["#", "Mitjà", "Notícies"],
        align: ["l", "l", "r"],
        rows: PR.topMitjans.slice(0, 15).map((item, i) => [String(i + 1), item.label, n(item.value)]),
      },
      {
        t: "table",
        id: "cap6.topNoticies",
        title: "Notícies amb més valor publicitari",
        head: ["Titular", "Mitjà", "Data", "Valor"],
        align: ["l", "l", "l", "r"],
        rows: PR.topNoticies.slice(0, 10).map((item) => [item.title, item.mitja, item.data, eur(item.valor)]),
      },
      {
        t: "note",
        id: "cap6.note",
        text: `app de clipping de la Capitalitat (reculls de premsa setmanals). Compten les notícies classificades (automàtiques o revisades); les descartades, les pendents de revisar${PR.pendents ? ` (${n(PR.pendents)} a la data de tall)` : ""} i les de campanya «Sistema» no hi compten. Valor publicitari = AVE de premsa, ràdio i TV + valor mensual online.`,
      },
    ],
  });

  /* 7. Xarxes socials */
  chapters.push({
    id: "cap7",
    number: 7,
    title: "Xarxes socials",
    source: "manual",
    blocks: [
      { t: "h1", id: "cap7", number: 7, text: "Xarxes socials" },
      { t: "p", id: "cap7.intro", text: "Rendiment del perfil d'Instagram @bcn_arquitectura durant tot el 2026, a partir de les dades extretes de Metricool." },
      {
        t: "kpis",
        id: "cap7.kpis",
        items: [
          { id: "cap7.seguidors", value: SEMESTRAL.seguidorsInstagram, label: "Seguidors Instagram", prev: SEMESTRAL.seguidorsInstagram, pending: true },
          { id: "cap7.creixement", value: 10350, label: "Nous seguidors", prev: 10350, pending: true },
          { id: "cap7.visualitzacions", value: 7380000, label: "Visualitzacions", prev: 7380000, pending: true },
          { id: "cap7.interaccions", value: 29120, label: "Interaccions", prev: 29120, pending: true },
        ],
      },
      {
        t: "table",
        id: "cap7.top",
        title: "Publicacions amb més abast",
        head: ["Data", "Publicació", "Abast", "M'agrada", "Compartit"],
        manual: true,
        rows: [["", "", "", "", ""]],
      },
      { t: "note", id: "cap7.note", text: "Metricool, perfil @bcn_arquitectura, període 1 de gener – 31 de desembre de 2026." },
    ],
  });

  /* 8. Web */
  chapters.push({
    id: "cap8",
    number: 8,
    title: "Web",
    source: "manual",
    blocks: [
      { t: "h1", id: "cap8", number: 8, text: "Web" },
      { t: "p", id: "cap8.intro", text: "Dades del web oficial de la Capitalitat (barcelona.cat/capitalmundialarquitectura), mesurades amb Plausible Analytics, període 1 de gener – 31 de desembre de 2026." },
      {
        t: "kpis",
        id: "cap8.kpis",
        items: [
          { id: "cap8.visitants", value: SEMESTRAL.visitantsWeb, label: "Visitants únics", prev: SEMESTRAL.visitantsWeb, pending: true },
          { id: "cap8.pagines", value: 884669, label: "Visualitzacions de pàgina", prev: 884669, pending: true },
          { id: "cap8.perVisita", value: 3.45, label: "Pàgines per visita", fmt: "dec", prev: 3.45, pending: true },
          { id: "cap8.durada", value: "3m 54s", label: "Durada mitjana de la visita", prev: "3m 54s", pending: true },
        ],
      },
      {
        t: "table",
        id: "cap8.fonts",
        title: "Fonts de trànsit",
        head: ["Font", "Visitants"],
        align: ["l", "r"],
        manual: true,
        rows: [["Directe / cap", ""], ["Google (cerca orgànica)", ""], ["Ecosia", ""], ["Instagram", ""], ["Facebook", ""]],
      },
      { t: "note", id: "cap8.note", text: "Plausible Analytics. Si es configura la clau de Plausible al servidor del Gestor, aquestes xifres es poden llegir automàticament." },
    ],
  });

  /* 9. Patrocinis */
  chapters.push({
    id: "cap9",
    number: 9,
    title: "Patrocinis",
    source: "manual",
    blocks: [
      { t: "h1", id: "cap9", number: 9, text: "Patrocinis" },
      { t: "p", id: "cap9.intro", text: "L'estructura de patrocini de la Capitalitat es va organitzar en tres nivells: Patrocinador Principal, Patrocinador Oficial i Col·laborador." },
      {
        t: "kpis",
        id: "cap9.kpis",
        items: [
          { id: "cap9.nombre", value: 8, label: "Patrocinadors i col·laboradors", prev: 8, pending: true },
          { id: "cap9.total", value: SEMESTRAL.patrocini, label: "Valor total confirmat", fmt: "eur", prev: SEMESTRAL.patrocini, pending: true },
          { id: "cap9.nivells", value: 3, label: "Nivells de patrocini" },
        ],
      },
      { t: "table", id: "cap9.detall", head: ["Nivell", "Patrocinador", "Cash", "Espècies", "Total"], align: ["l", "l", "r", "r", "r"], rows: PATROCINADORS, manual: true, totalRow: true },
      { t: "note", id: "cap9.note", text: "les aportacions en espècies es tanquen de manera definitiva al final de la Capitalitat. Actualitzar amb les xifres definitives." },
    ],
  });

  /* 10. Voluntariat */
  const volInscrites = N("cap10.inscrites", SEMESTRAL.voluntaris);
  const volEfectives = N("cap10.efectives", 106);
  chapters.push({
    id: "cap10",
    number: 10,
    title: "Voluntariat",
    source: "manual",
    blocks: [
      { t: "h1", id: "cap10", number: 10, text: "Voluntariat" },
      { t: "p", id: "cap10.intro", text: "La convocatòria de voluntariat de Barcelona 2026 no buscava «personal de suport» en el sentit convencional, sinó ambaixadores i ambaixadors ciutadans de l'arquitectura." },
      {
        t: "kpis",
        id: "cap10.kpis",
        items: [
          { id: "cap10.inscrites", value: SEMESTRAL.voluntaris, label: "Persones inscrites", prev: SEMESTRAL.voluntaris, pending: true },
          { id: "cap10.formades", value: 143, label: "Persones formades", prev: 143, pending: true },
          { id: "cap10.efectives", value: 106, label: "Participants efectives", prev: 106, pending: true },
          { id: "cap10.hores", value: 1450.75, label: "Hores executades", fmt: "dec", prev: 1450.75, pending: true },
        ],
      },
      { t: "p", id: "cap10.ratio", text: `Han participat efectivament el ${pct(volEfectives, volInscrites)} de les persones inscrites a la convocatòria.` },
      {
        t: "table",
        id: "cap10.hores.taula",
        title: "Hores per tipus d'activitat",
        head: ["Tipus d'activitat", "Hores"],
        align: ["l", "r"],
        manual: true,
        rows: [["Exposicions", ""], ["Debats i conferències", ""], ["Cultura contemporània", ""], ["Tallers", ""], ["Rutes i visites", ""], ["Altres", ""]],
      },
    ],
  });

  /* 11. Mediació */
  chapters.push({
    id: "cap11",
    number: 11,
    title: "Mediació",
    source: "mix",
    blocks: [
      { t: "h1", id: "cap11", number: 11, text: "Mediació" },
      { t: "p", id: "cap11.intro", text: "El programa de mediació ha acompanyat grups i públics específics a les exposicions i activitats de la Capitalitat amb visites guiades i dinamitzades." },
      {
        t: "kpis",
        id: "cap11.kpis",
        items: [
          { id: "cap11.participants", value: PA.mediacio, label: "Participants en visites de mediació" },
          { id: "cap11.visites", value: null, label: "Visites de mediació", pending: true },
          { id: "cap11.grups", value: null, label: "Grups i escoles", pending: true },
        ],
      },
      { t: "note", id: "cap11.note", text: "participants: full de Capitalitat, participació d'origen «Mediació · visites guiades». Visites i grups: pendents de la pestanya MEDIACIÓ." },
    ],
  });

  /* 12. Gestió de públics */
  const inscrTotals = N("cap12.totals", I.totals);
  chapters.push({
    id: "cap12",
    number: 12,
    title: "Gestió de públics",
    source: "auto",
    blocks: [
      { t: "h1", id: "cap12", number: 12, text: "Gestió de públics" },
      {
        t: "p",
        id: "cap12.intro",
        text: `L'eina d'inscripcions web ha gestionat ${n(inscrTotals)} inscripcions, de les quals ${n(inscrConfirmades)} (${pct(inscrConfirmades, inscrTotals)}) han quedat confirmades. ${n(N("cap12.persones", I.persones))} persones diferents s'hi han inscrit, amb una mitjana de ${(inscrConfirmades / Math.max(1, N("cap12.persones", I.persones))).toLocaleString("ca-ES", { maximumFractionDigits: 2 })} inscripcions per persona.`,
      },
      {
        t: "kpis",
        id: "cap12.kpis",
        items: [
          { id: "cap12.totals", value: I.totals, label: "Inscripcions gestionades" },
          { id: "base.inscripcions", value: I.confirmades, label: "Confirmades" },
          { id: "cap12.persones", value: I.persones, label: "Persones úniques" },
          { id: "cap12.bcn", value: I.bcnPct, label: "Des de Barcelona", fmt: "pct" },
        ],
      },
      { t: "bars", id: "cap12.estats", title: "Inscripcions per estat", items: itemsOf(I.estats) },
      { t: "bars", id: "cap12.ambit", title: "Procedència (inscripcions confirmades)", items: itemsOf(I.ambit) },
      { t: "bars", id: "cap12.zones", title: "Districtes i municipis amb més inscripcions", items: itemsOf(I.zones, 12) },
      { t: "bars", id: "cap12.genere", title: "Gènere", items: itemsOf(I.genere) },
      { t: "bars", id: "cap12.arquitecte", title: "Arquitectes", items: itemsOf(I.arquitecte) },
      { t: "bars", id: "cap12.canal", title: "Com ens han conegut", items: itemsOf(I.canal) },
      { t: "bars", id: "cap12.idioma", title: "Idioma de la inscripció", items: itemsOf(I.idioma) },
      {
        t: "note",
        id: "cap12.note",
        text: `exportació anonimitzada de l'eina d'inscripcions (${I.exportat || "darrera exportació"}). Sense noms, correus, telèfons ni IP; el codi postal es converteix en districte o municipi. S'exclouen les inscripcions anònimes i les de les activitats cancel·lades.`,
      },
    ],
  });

  /* 13. Accessibilitat */
  const acc = P.access;
  const accCount = N("cap13.accessibles", acc.anyCount);
  chapters.push({
    id: "cap13",
    number: 13,
    title: "Accessibilitat",
    subtitle: "Accessibilitat física i recursos per tipologia · Activitats accessibles: nombre i percentatge respecte del total · Comparativa amb les activitats no accessibles",
    source: "auto",
    blocks: [
      { t: "h1", id: "cap13", number: 13, text: "Accessibilitat" },
      {
        t: "p",
        id: "cap13.intro",
        text: `Del total de ${n(activitats)} activitats, ${n(accCount)} (${pct(accCount, activitats)}) incorporaven almenys una mesura d'accessibilitat. La mesura més freqüent ha estat l'accessibilitat per a persones amb mobilitat reduïda.`,
      },
      {
        t: "kpis",
        id: "cap13.kpis",
        items: [
          { id: "cap13.accessibles", value: acc.anyCount, label: "Activitats accessibles" },
          { id: "cap13.pct", value: pctNum(accCount, activitats), label: "Respecte del total", fmt: "pct" },
          { id: "cap13.noAccessibles", value: activitats - accCount, label: "Activitats sense mesures" },
        ],
      },
      { t: "bars", id: "cap13.mesures", title: "Activitats per mesura d'accessibilitat", items: itemsOf(acc.measures) },
      { t: "h2", id: "cap13.h.tipologia", text: "13.1 Accessibilitat física i recursos per tipologia" },
      {
        t: "table",
        id: "cap13.tipologia",
        head: ["Tipologia", "Activitats", "Accessibles", "%", "Mob. reduïda", "Ràdio guia", "Subtitulació", "Lectura fàcil", "LSC", "Braille"],
        align: ["l", "r", "r", "r", "r", "r", "r", "r", "r", "r"],
        rows: acc.perTipologia,
        totalRow: true,
      },
      { t: "h2", id: "cap13.h.comparativa", text: "13.2 Comparativa amb les activitats no accessibles" },
      {
        t: "table",
        id: "cap13.comparativa",
        head: ["", "Activitats", "% del total", "Inscripcions confirmades", "Mitjana per activitat"],
        align: ["l", "r", "r", "r", "r"],
        rows: [
          ["Amb mesures d'accessibilitat", n(acc.comparativa.acc.activitats), pct(acc.comparativa.acc.activitats, P.total), n(acc.comparativa.acc.inscripcions), (acc.comparativa.acc.inscripcions / Math.max(1, acc.comparativa.acc.activitats)).toLocaleString("ca-ES", { maximumFractionDigits: 1 })],
          ["Sense mesures", n(acc.comparativa.noacc.activitats), pct(acc.comparativa.noacc.activitats, P.total), n(acc.comparativa.noacc.inscripcions), (acc.comparativa.noacc.inscripcions / Math.max(1, acc.comparativa.noacc.activitats)).toLocaleString("ca-ES", { maximumFractionDigits: 1 })],
        ],
      },
      { t: "note", id: "cap13.note", text: "camps d'accessibilitat del Gestor de programació per activitat. Inscripcions: confirmades a l'eina web, lligades a l'activitat per l'identificador web." },
      { t: "h3", id: "cap13.h.idiomes", text: "Idiomes de les activitats" },
      { t: "bars", id: "cap13.idiomes", title: "Activitats per idioma", items: itemsOf(P.idiomes) },
    ],
  });

  /* 14. Finances */
  const pressupostTotal = N("cap14.total", 11100000);
  const tancament = N("cap14.tancament", null);
  const finBlocks = [
    { t: "h1", id: "cap14", number: 14, text: "Finances" },
    { t: "p", id: "cap14.intro", text: "Totes les xifres d'aquest capítol s'expressen amb IVA inclòs." },
    { t: "h2", id: "cap14.h.global", text: "14.1 Execució pressupostària i tancament a 31 de desembre" },
    {
      t: "kpis",
      id: "cap14.kpis",
      items: [
        { id: "cap14.total", value: 11100000, label: "Pressupost total", fmt: "eur" },
        { id: "cap14.tancament", value: null, label: "Tancament a 31/12", fmt: "eur", prev: SEMESTRAL.execucio, pending: true },
        { id: "cap14.pct", value: tancament ? pctNum(tancament, pressupostTotal) : null, label: "Percentatge executat", fmt: "pct" },
      ],
    },
    ...(tancament ? [{ t: "donut", id: "cap14.donut", value: pctNum(tancament, pressupostTotal), label: "executat a 31/12" }] : []),
    { t: "h2", id: "cap14.h.mivau", text: "14.2 Aportació del MIVAU i ingressos" },
    {
      t: "table",
      id: "cap14.ingressos",
      head: ["Ingressos", "Import (IVA inclòs)"],
      align: ["l", "r"],
      manual: true,
      rows: [["Ajuntament de Barcelona", "3.700.000 €"], ["Generalitat de Catalunya", "3.700.000 €"], ["MIVAU", ""]],
    },
    { t: "h2", id: "cap14.h.despesa", text: "14.3 Despesa per modalitat i tipologia d'activitat" },
  ];
  if (F.status === "ok") {
    finBlocks.push(
      {
        t: "table",
        id: "cap14.modalitat",
        head: ["Modalitat", "Propostes", "Activitats", "Import (IVA inclòs)"],
        align: ["l", "r", "r", "r"],
        rows: F.perModalitat.map((item) => [item.label, n(item.proposals), n(item.activities), eur(item.amount)]),
        totalRow: true,
      },
      {
        t: "table",
        id: "cap14.tipologia",
        head: ["Tipologia", "Propostes", "Activitats", "Import (IVA inclòs)"],
        align: ["l", "r", "r", "r"],
        rows: F.perCategoria.map((item) => [item.label, n(item.proposals), n(item.activities), eur(item.amount)]),
        totalRow: true,
      },
      { t: "bars", id: "cap14.tipologia.chart", title: "Despesa per tipologia d'activitat", fmt: "eur", items: F.perCategoria.filter((item) => item.label !== "Total").map((item) => ({ label: item.label, value: item.amount })) },
      { t: "note", id: "cap14.note", text: "base de pressupost del Gestor CMA, cost directe imputat a cada proposta. Modalitat A: activitats sense cost per a la Capitalitat; B: cofinançades; C: finançades al 100%." },
    );
  } else {
    finBlocks.push(todo("cap14.pressupost", F.status === "noauth" ? "Per carregar la despesa per modalitat i tipologia, obre la pestanya Pressupost, inicia-hi sessió i torna a «Recalcular dades»." : `No s'ha pogut llegir el pressupost${F.error ? ` (${F.error})` : ""}.`));
  }
  chapters.push({ id: "cap14", number: 14, title: "Finances", subtitle: "Aportació del MIVAU · Execució pressupostària i tancament a 31 de desembre · Despesa per modalitat i tipologia d'activitat", source: "mix", blocks: finBlocks });

  /* 15-17. Enquestes */
  const survey = (number, id, title, intro, kpis) => ({
    id,
    number,
    title,
    source: "manual",
    blocks: [
      { t: "h1", id, number, text: title },
      { t: "p", id: `${id}.intro`, text: intro },
      { t: "kpis", id: `${id}.kpis`, items: kpis },
      { t: "table", id: `${id}.taula`, head: ["Ítem", "Valoració"], align: ["l", "r"], manual: true, rows: [["", ""]] },
      { t: "note", id: `${id}.note`, text: "resultats de l'enquesta (web de resultats de satisfacció de la Capitalitat)." },
    ],
  });
  chapters.push(
    survey(15, "cap15", "Enquestes de valoració dels agents", "Enquesta de valoració adreçada a les entitats organitzadores d'activitats de la Capitalitat, amb formularis diferenciats segons la modalitat de finançament.", [
      { id: "cap15.respostes", value: 28, label: "Respostes vàlides", prev: 28, pending: true },
      { id: "cap15.valoracio", value: 9.07, label: "Valoració global (0-10)", fmt: "dec", prev: 9.07, pending: true },
    ]),
    survey(16, "cap16", "Enquestes de satisfacció de la ciutadania", "Qüestionari de satisfacció i impacte adreçat a les persones participants a les activitats.", [
      { id: "cap16.respostes", value: null, label: "Respostes", pending: true },
      { id: "cap16.satisfaccio", value: null, label: "Satisfacció general (0-10)", fmt: "dec", pending: true },
      { id: "cap16.recomanaria", value: null, label: "Ho recomanaria", fmt: "pct", pending: true },
    ]),
    survey(17, "cap17", "Enquestes de satisfacció del voluntariat", "Enquesta adreçada a les persones voluntàries que han participat al programa.", [
      { id: "cap17.respostes", value: null, label: "Respostes", pending: true },
      { id: "cap17.satisfaccio", value: null, label: "Satisfacció general (0-10)", fmt: "dec", pending: true },
    ]),
  );

  return chapters;
}
