/* Hôtel des ventes Forever, interface version 2 (jeux/wow-forever/hv-site/site-v2).
   Une seule page, routage par l'ancre de l'adresse, données JSON statiques du dossier data/, aucune dépendance :
   les graphiques sont dessinés en SVG. Langage visuel : hv-site/maquette/maquette.html.
   Adresses : #/accueil  #/classement?periode=g-7&classe=&sc=&tri=valeur&q=  #/objet/<id>?fenetre=30
              #/artisanat?metier=&diff=&tri=&etat=&niveau=&q=  #/recette/<spell>  #/farm?type=&metier=&classe=&tri=&q=
              #/recherche?q=  #/mes-objets  #/methode  #/faveur?metier=&tri=&etat=&vue=&q=
              #/tension?vue=&niveau=&classe=&sc=&soutenu=&tri=&q=
              #/anomalies?vue=&jour=&tri=&q=  #/profil  #/marche
   Depuis le 05/12/2026 (refonte), #/accueil est « Que faire maintenant », réglé par le profil du lecteur (#/profil), et
   l'ancien accueil (tuiles du jour, ce qui monte, baisse ou manque) ouvre la page #/marche. Depuis le 06/12/2026, les
   tuiles du jour sont aussi en tête de l'accueil (demande d'Emmanuel).
   Champs récents des données, tous facultatifs (un bloc dont la donnée manque n'est pas affiché) :
   data/courbes.json, data/bis.json (rang par spécialisation au niveau 60 ; paramètre bis= du classement et de
   l'artisanat), meta.marche, et dans objets/<id>.json : conseil, heures, profil_heures, profondeur, paliers, fourchette. */
"use strict";
(() => {
  const D = { meta: null, index: [], parId: new Map(), cache: new Map(), graphiques: [], courbes: null, v14: new Map(), jeton: 0, surTri: null, rafraichir: null };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const VIDE = "–", ND = `<span class="nd">${VIDE}</span>`, NBSP = "\u00a0";
  const nb = (x) => x != null && x !== "" && Number.isFinite(Number(x));
  const fmtN = (x, d = 0) => nb(x) ? Number(x).toLocaleString("fr-FR", { maximumFractionDigits: d }) : VIDE;
  const fmtQ = (x) => fmtN(x, nb(x) && Math.abs(x) < 10 ? 1 : 0);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const WH = (id) => `https://www.wowhead.com/forever/item=${id}`;
  const WHS = (s) => `https://www.wowhead.com/forever/spell=${s}`;
  const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const JOURS_C = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  const TYPES_FARM = { recolte: "Récolte", peche: "Pêche", butin: "Butin de créatures", autre: "Autres butins" };
  const QUAL = { Mauvais: "mauvais", Commun: "commun", Inhabituel: "inhabituel", Rare: "rare", Epique: "epique" };
  const QUAL_LIB = { Mauvais: "Médiocre", Commun: "Commun", Inhabituel: "Inhabituel", Rare: "Rare", Epique: "Épique" };
  const qcl = (q) => "q-" + (QUAL[q] || "commun");
  /* Ventes soutenues : le seuil des blocs de l'accueil (unités et cuivre par jour sur 7 jours, munitions exclues). */
  const SEUIL = { vj: 150, valj: 3000000, manque_h: 6 };
  const C = { med: "var(--serie-1)", pl: "var(--serie-2)", vendus: "var(--serie-3)", dep: "var(--serie-3b)", stock: "var(--serie-4)", stockfin: "var(--serie-4b)", neutre: "var(--serie-n)" };

  // ------------------------------------------------------------------ formats
  function dateFr(j, court = false) {
    if (!j) return VIDE;
    const d = new Date(j + "T12:00:00"), n = d.getDate() === 1 ? "1er" : d.getDate();
    return court ? `${JOURS_C[d.getDay()]} ${n} ${MOIS_C[d.getMonth()]}` : `${JOURS[d.getDay()]} ${n} ${MOIS[d.getMonth()]}`;
  }
  const dateCourt = (j) => j.slice(8, 10) + "/" + j.slice(5, 7);
  /* Journées de collecte incomplète sautées entre deux journées complètes : la comparaison dit pourquoi elle saute un jour. */
  const ecartees = (js, prec, der) => {
    const l = prec && der ? (js || []).filter((j) => j.jour > prec.jour && j.jour < der.jour && !j.complet) : [];
    const t = l.map((j) => `${dateFr(j.jour)} est écarté de la comparaison : collecte incomplète, ${heuresTxt(j.heures)} relevées sur 24`).join(" ; ");
    return t ? t.charAt(0).toUpperCase() + t.slice(1) + "." : "";
  };
  const noteEcartees = (js, prec, der) => { const t = ecartees(js, prec, der); return t ? `<span class="note-ec">${esc(t)}</span>` : ""; };
  const heuresTxt = (x) => nb(x) ? fmtN(x, 1) + NBSP + "h" : VIDE;
  /* Temps de recharge d'une recette (heures ; 0 : recharge connue, durée non lue). */
  const dureeRecharge = (h) => !h ? "" : h < 1 ? `${fmtN(60 * h)}${NBSP}min` : h < 24 ? `${fmtN(h, 1)}${NBSP}h` : `${fmtN(h / 24, 1)}${NBSP}j`;
  const cadenceRecharge = (h) => !h ? "durée de la recharge à relever" : h === 1 ? "une fabrication par heure" : h < 20 ? `une fabrication toutes les ${dureeRecharge(h)}` : h < 36 ? "une fabrication par jour" : `une fabrication tous les ${fmtN(h / 24)}${NBSP}jours`;
  const etqRecharge = (h) => h == null ? "" : `<span class="etq-r" title="${h ? `Recette à temps de recharge : ${esc(cadenceRecharge(h))} et par personnage. La taille du marché n'en tient pas compte.` : "Recette à temps de recharge et par personnage, dont la durée reste à relever."}">recharge${h ? NBSP + dureeRecharge(h) : ""}</span>`;
  /* Camp des recettes : une recette dont l'objet qui l'enseigne (plan, patron, formule, recette, schéma) n'est accessible
     qu'à un camp. camp : « alliance », « horde », « inconnu » (aucune source connue), « neutre » ou vide (pas encore relevé). */
  const CAMPS = { alliance: "Alliance", horde: "Horde" }, CAMPS_DE = { alliance: "l'Alliance", horde: "la Horde" };
  const MOTS_PLAN = [["Plans:", "Plan"], ["Pattern:", "Patron"], ["Formula:", "Formule"], ["Schematic:", "Schéma"], ["Recipe:", "Recette"]];
  const MOT_METIER = { 164: "Plan", 165: "Patron", 197: "Patron", 333: "Formule", 202: "Schéma" };
  const motPlan = (metier, nom) => { const m = MOTS_PLAN.find(([p]) => String(nom || "").startsWith(p)); return m ? m[1] : MOT_METIER[metier] || "Recette"; };
  /* Sources d'un objet-recette en une ligne : quêtes avec leur camp, marchands avec le camp qu'ils servent, butin. */
  function sourcesCamp(s) {
    if (!s) return "";
    const sert = (a, h) => { const ca = a != null && a >= 0, ch = h != null && h >= 0; return ca && ch ? "les deux camps" : ca ? "Alliance" : ch ? "Horde" : "aucun camp"; };
    const q = (s.quetes || []).map(([, side, nom]) => `quête ${nom} (${side === 1 ? "Alliance" : side === 2 ? "Horde" : "les deux camps"})`);
    const mm = s.marchands || [], m = mm.slice(0, 3).map(([, a, h, nom]) => `marchand ${nom} (${sert(a, h)})`);
    if (mm.length > 3) m.push(`${fmtN(mm.length - 3)} autre${mm.length > 4 ? "s" : ""} marchand${mm.length > 4 ? "s" : ""}`);
    return [...q, ...m, ...(s.butin ? [`butin de ${fmtN(s.butin)} monstre${s.butin > 1 ? "s" : ""}`] : [])].join(", ");
  }
  /* Hors de portée du lecteur : le plan est réservé à l'autre camp que le sien. Sans camp choisi, rien n'est hors de portée. */
  const horsCamp = (camp) => (camp === "alliance" || camp === "horde") && monCamp !== "tous" && camp !== monCamp;
  /* Camp d'un objet (data/camps.json, 02/12/2026, question d'Emmanuel devant deux « Bannière de faction ») : le jeu réserve
     quelques objets à un camp, et la bannière existe en deux objets du même nom, un par camp. Ce n'est pas le camp d'une
     recette : celui-ci dit qui peut l'apprendre, celui-là qui peut se servir de l'objet. Sans le fichier, rien ne s'affiche. */
  const campObjLu = (doc) => { const m = new Map(); if (doc) for (const c of ["horde", "alliance"]) for (const i of Array.isArray(doc[c]) ? doc[c] : []) m.set(Number(i), c); return m; };
  const campObjet = (id) => (id != null && D.campObj && D.campObj.get(Number(id))) || null;
  const campCourt = (id) => { const c = campObjet(id); return c ? `${CAMPS[c]} seulement` : ""; };
  /* Recette hors de portée du lecteur : son plan est réservé à l'autre camp, ou son produit l'est. */
  const horsRec = (x) => horsCamp(x.camp) || horsCamp(x.campP);
  const etqCampObj = (id, produit) => {
    const camp = campObjet(id); if (!camp) return "";
    const t = `${produit ? "Objet fabriqué" : "Objet"} que le jeu réserve à ${CAMPS_DE[camp]} : un personnage de l'autre camp ne peut pas s'en servir.`;
    return `<span class="etq-c${horsCamp(camp) || monCamp === "tous" ? "" : " mien"}" title="${esc(t)}">${produit ? "produit " : ""}${CAMPS[camp]} seulement</span>`;
  };
  /* Avis de camp d'un objet, en clair : sur sa fiche, ou sur la page de la recette qui le fabrique (produit). Il nomme
     l'objet du même nom, s'il en existe un : c'est lui que l'on prend pour l'autre. */
  function avisCampObj(o, produit) {
    const camp = o ? campObjet(o.id) : null; if (!camp) return "";
    const hors = horsCamp(camp), autre = camp === "alliance" ? "horde" : "alliance";
    const jumeaux = o.nom ? D.index.filter((x) => x.id !== o.id && x.nom === o.nom).map((x) => `<a href="#/objet/${x.id}">${esc(x.nom)}</a>${campObjet(x.id) ? ` (${campCourt(x.id)})` : ""}`) : [];
    const quoi = !produit ? "cet objet" : D.parId.has(o.id) ? `l'objet fabriqué, <a href="#/objet/${o.id}">${esc(o.nom)}</a>,` : "l'objet fabriqué";
    return `<p class="avis-c${hors || monCamp === "tous" ? "" : " mien"}"><b>${produit ? "Produit" : "Objet"} ${CAMPS[camp]} seulement${hors ? " : un piège pour " + CAMPS_DE[monCamp] : ""}.</b> Le jeu réserve ${quoi} à ${CAMPS_DE[camp]} : un personnage de ${CAMPS_DE[autre]} ne peut pas s'en servir.${camp === "alliance" ? " Cet hôtel des ventes est celui de la Horde : les ventes et les prix de cet objet n'y reflètent pas une demande d'usage, à lire avec prudence." : ""}${jumeaux.length ? ` À ne pas confondre avec ${jumeaux.join(", ")}, qui porte${jumeaux.length > 1 ? "nt" : ""} le même nom.` : ""}</p>`;
  }
  const etqCamp = (camp, metier, lien, info) => {
    if (camp === "inconnu") return '<span class="etq-i" title="Wowhead Forever ne connaît aucune source à cette recette : ni quête, ni marchand, ni butin. Ce n\'est pas un piège établi.">source inconnue</span>';
    if (camp !== "alliance" && camp !== "horde") return "";
    const mot = motPlan(metier, info && info.nom), src = sourcesCamp(info && info.sources);
    const t = `${mot} que seule ${CAMPS_DE[camp]} peut obtenir${src ? " : " + src : ""}. ${lien === "bop" ? "Lié quand ramassé : introuvable pour l'autre camp." : "Non lié : l'autre camp ne l'obtient qu'en l'achetant à un joueur."}`;
    return `<span class="etq-c${horsCamp(camp) || monCamp === "tous" ? "" : " mien"}" title="${esc(t)}">${mot.toLowerCase()} ${CAMPS[camp]} seulement</span>`;
  };
  /* Avis de camp, en clair, sur la page d'une recette, d'un objet fabriqué ou du plan lui-même (soi). */
  function avisCamp({ camp, lien, plan, metier, info, recette, soi, enseigne }) {
    if (camp !== "alliance" && camp !== "horde" && camp !== "inconnu") return "";
    const mot = motPlan(metier, info && info.nom), nomPlan = (info && info.nom) || `${mot.toLowerCase()} ${plan}`;
    const lienPlan = soi ? `ce ${mot.toLowerCase() === "recette" ? "parchemin de recette" : mot.toLowerCase()}` : plan && D.parId.has(plan) ? `<a href="#/objet/${plan}">${esc(nomPlan)}</a>` : plan ? `<a href="${WH(plan)}" target="_blank" rel="noopener">${esc(nomPlan)} ↗</a>` : esc(nomPlan);
    const pour = recette ? `<i>${esc(recette)}</i> : ` : "", suite = enseigne ? ` Il enseigne ${enseigne}.` : "";
    if (camp === "inconnu") return `<p class="avis-c inconnu"><b>Source inconnue.</b> ${pour}Wowhead Forever ne connaît aucune source à ${lienPlan} : ni quête, ni marchand, ni butin. Ce n'est pas un piège établi, mais rien ne dit comment l'apprendre.${suite}</p>`;
    const src = sourcesCamp(info && info.sources), hors = horsCamp(camp);
    /* Le plan lui-même se vend-il ici ? C'est ce qui décide, pour l'autre camp, entre un piège et un achat. */
    const op = plan && lien !== "bop" ? D.parId.get(plan) : null;
    const ici = lien === "bop" ? "" : op && op.st > 0 && nb(op.pl) ? ` Il est en vente à cet hôtel des ventes : ${fmtN(op.st)} en vente, à partir de ${prixTexte(op.pl)}.`
      : op ? ` Il a déjà été vu à cet hôtel des ventes, aucun en vente au dernier relevé.` : ` Il n'a jamais été vu à cet hôtel des ventes.`;
    return `<p class="avis-c${hors || monCamp === "tous" ? "" : " mien"}"><b>${mot} ${CAMPS[camp]} seulement${hors ? " : un piège pour " + CAMPS_DE[monCamp] : ""}.</b> ${pour}${pour ? "seule" : "Seule"} ${CAMPS_DE[camp]} peut obtenir ${lienPlan}.${src ? ` Source : ${esc(src)}.` : ""} ${lien === "bop" ? "Il est lié quand ramassé : introuvable pour l'autre camp." : "Il n'est pas lié : l'autre camp ne l'obtient qu'en l'achetant à un joueur."}${ici}${suite}</p>`;
  }
  /* Comment apprendre une recette (data/apprendre.json, 23/11/2026) : du chemin le plus simple au plus long, et seulement
     ce qui existe. Connue d'office, formateur, puis l'objet qui l'enseigne : en vente à cet hôtel des ventes, chez un
     marchand (zone, camp servi, prix, stock, réputation exigée), en récompense de quête, en butin. Les noms de zones et
     de factions du relevé sont anglais : ceux du jeu en français quand ils sont connus, l'anglais sinon. */
  const ZONES_FR = { Duskwood: "Bois de la Pénombre", Wetlands: "Les Paluns", "Elwynn Forest": "Forêt d'Elwynn", "Silverpine Forest": "Forêt des Pins argentés",
    "Eastern Plaguelands": "Maleterres de l'est", "Western Plaguelands": "Maleterres de l'ouest", Darkshore: "Sombrivage", Undercity: "Fossoyeuse",
    "Dustwallow Marsh": "Marécage d'Âprefange", "Stormwind City": "Hurlevent", Ironforge: "Forgefer", "Blackrock Depths": "Profondeurs de Rochenoire",
    "Thunder Bluff": "Les Pitons du Tonnerre", "The Barrens": "Les Tarides", "Dire Maul": "Hache-Tripes", "Hillsbrad Foothills": "Contreforts de Hautebrande",
    Badlands: "Terres ingrates", "Stranglethorn Vale": "Vallée de Strangleronce", Ashenvale: "Orneval", "Ruins of Ahn'Qiraj": "Ruines d'Ahn'Qiraj", Feralas: "Féralas",
    "Alterac Mountains": "Montagnes d'Alterac", Felwood: "Gangrebois", "Blasted Lands": "Terres foudroyées", Westfall: "Marche de l'Ouest", "Thousand Needles": "Mille pointes",
    Desolace: "Désolace", "Stonetalon Mountains": "Les Serres-Rocheuses", "Redridge Mountains": "Les Carmines", "Arathi Highlands": "Hautes-terres d'Arathi",
    "Burning Steppes": "Steppes ardentes", "The Hinterlands": "Les Hinterlands", "Un'Goro Crater": "Cratère d'Un'Goro", Moonglade: "Reflet-de-Lune", "Mount Hyjal": "Mont Hyjal",
    Winterspring: "Berceau-de-l'Hiver", "Swamp of Sorrows": "Marais des Chagrins", "Tirisfal Glades": "Clairières de Tirisfal",
    "Deadwind Pass": "Défilé de Deuillevent", "Searing Gorge": "Gorge des Vents brûlants" };
  const FACTIONS_FR = { "Argent Dawn": "Aube d'argent", "Cenarion Circle": "Cercle cénarien", "Zandalar Tribe": "Tribu Zandalar", "Timbermaw Hold": "Les Grumegueules",
    "Thorium Brotherhood": "Confrérie du thorium", "Earthen Ring": "Cercle terrestre", "Hydraxian Waterlords": "Les Hydraxiens" };
  const RANGS_FR = { Neutral: "Neutre", Friendly: "Amical", Honored: "Honoré", Revered: "Révéré", Exalted: "Exalté" };
  const SPEC_FR = { Armorsmith: "Fabricant d'armures", Weaponsmith: "Fabricant d'armes", "Master Swordsmith": "Maître fabricant d'épées", "Master Axesmith": "Maître fabricant de haches",
    "Master Hammersmith": "Maître fabricant de marteaux", "Tribal Leatherworking": "Travail du cuir tribal", "Elemental Leatherworking": "Travail du cuir élémentaire",
    "Dragonscale Leatherworking": "Travail du cuir d'écailles de dragon" };
  const AUTRES_FR = { "contained-in-object": "dans un coffre ou un objet du monde", "contained-in-item": "dans un objet à ouvrir", "pick-pocketed-from": "par vol à la tire" };
  const LE_PLAN = { Plan: "le plan", Patron: "le patron", Formule: "la formule", "Schéma": "le schéma", Recette: "le parchemin de recette" };
  /* Monnaies des plans payés hors pièces (troisième relevé, 23/11/2026) : nom français quand il est sûr, anglais sinon
     (Tarnished Undermine Real est propre à Forever : pas de traduction inventée). */
  const MONNAIES_FR = { "Merchant's Favor": "Faveur de marchand" };
  /* Faveur de marchand : son identifiant de monnaie sur Wowhead Forever, et l'étiquette « Faveur 30 » d'une recette dont le
     plan s'achète en Faveur (colonne faveur de data/artisanat.json), qui mène à la page #/faveur. */
  const FAVEUR_ID = 3402;
  const etqFaveur = (q) => nb(q) ? `<a class="etq-fv" href="#/faveur" title="Le plan de cette recette s'achète ${fmtN(q)} points de Faveur de marchand, la monnaie des caisses détournées. Voir tout ce que la Faveur achète.">Faveur${NBSP}${fmtN(q)}</a>` : "";
  const WHN = (id) => `https://www.wowhead.com/forever/npc=${id}`, WHQ = (id) => `https://www.wowhead.com/forever/quest=${id}`, WHC = (id) => `https://www.wowhead.com/forever/currency=${id}`;
  const lienExt = (url, t) => `<a href="${url}" target="_blank" rel="noopener">${esc(t)}${NBSP}↗</a>`;
  const sertCamp = (a, h) => ({ a: a != null && a >= 0, h: h != null && h >= 0 });
  const campServi = (a, h) => { const s = sertCamp(a, h); return s.a && s.h ? "les deux camps" : s.a ? "Alliance seulement" : s.h ? "Horde seulement" : "aucun camp"; };
  const pasPourMoi = (a, h) => { const s = sertCamp(a, h); return monCamp === "horde" ? !s.h : monCamp === "alliance" ? !s.a : false; };
  const zoneFr = (AP, z) => { const n = z != null ? (AP.zones || {})[z] : null; return n ? ZONES_FR[n] || n : ""; };
  const deMetier = (m) => (/^[AEIOUÉH]/i.test(m) ? "d'" : "de ") + m;
  const repTexte = (rep) => !rep ? "" : `${FACTIONS_FR[rep[0]] || rep[0]}${rep[1] ? " " + (RANGS_FR[rep[1]] || rep[1]) : ""}${rep[2] ? `, spécialité ${SPEC_FR[rep[2]] || rep[2]}` : ""}`;
  /* Ce que demande un marchand pour un plan : les pièces, puis les monnaies et les objets exigés du relevé (cout).
     Rend { h: texte en HTML, or: équivalent en cuivre quand tout se chiffre, sinon null }. Un plan payé en Faveur de
     marchand reçoit son équivalent en or au cours des caisses détournées (AP.faveur : la remise la moins chère par point
     au relevé) ; un objet exigé en vente ici, son plancher. Rien n'est estimé sans ces deux sources. */
  function coutMarchand(prix, cout, AP, plan) {
    const parts = [], fav = AP.faveur; let or = prix > 0 ? prix : 0, chiffre = true;
    if (prix > 0) parts.push(`<b>${esc(prixTexte(prix))}</b>`);
    for (const [id, q] of (cout && cout.monnaies) || []) {
      const nom = (AP.monnaies || {})[id] || "monnaie " + id;
      let t = `<b>${fmtN(q)}</b>${NBSP}${lienExt(WHC(id), MONNAIES_FR[nom] || nom)}`;
      if (fav && Number(fav.monnaie) === Number(id) && nb(fav.par_point)) { or += q * fav.par_point;
        t += ` <span class="nd" title="${esc(`D'après la remise de caisse la moins chère par point au relevé du ${fav.photo || "jour"} : ${fav.caisse_nom || "caisse " + fav.caisse}, ${prixTexte(fav.remise)} la remise pour ${fmtN(fav.points)} points, soit ${prixTexte(fav.par_point)} le point. Faveur de base de la caisse, hors bonus de performance, d'après l'addon WaylaidCost : à vérifier en jeu.`)}">(soit environ ${esc(prixTexte(q * fav.par_point))} au cours des <a href="#/objet/${esc(fav.caisse)}">caisses</a>)</span>`; }
      else chiffre = false;
      parts.push(t);
    }
    for (const [id, q] of (cout && cout.objets) || []) {
      const oc = D.parId.get(Number(id)), nom = (AP.objets_cout || {})[id] || "objet " + id;
      let t = `<b>${fmtN(q)}</b>${NBSP}× ${oc ? `<a href="#/objet/${oc.id}">${esc(oc.nom)}</a>` : lienExt(WH(id), nom)}`;
      if (oc && oc.st > 0 && nb(oc.pl)) { or += q * oc.pl; t += ` <span class="nd">(en vente ici à partir de ${esc(prixTexte(oc.pl))} l'unité, soit ${esc(prixTexte(q * oc.pl))}${NBSP}: un plan achetable en or)</span>`; }
      else { chiffre = false; if (oc) t += ` <span class="nd">(déjà vu ici, aucun en vente au dernier relevé)</span>`; }
      parts.push(t);
    }
    if (!parts.length) return { h: prix === 0 ? `pas de prix en pièces${NBSP}: autre monnaie (${lienExt(WH(plan) + "#sold-by", "voir Wowhead")})` : "", or: null };
    const alt = cout && cout.alternatives > 1 ? ` ; autre prix possible (${lienExt(WH(plan) + "#sold-by", "voir Wowhead")})` : "";
    return { h: parts.join(" et ") + alt, or: chiffre && or > 0 ? or : null };
  }
  /* Chemins pour obtenir un objet-recette. ici : dire aussi s'il se vend à cet hôtel (faux sur la fiche du plan lui-même). */
  function cheminsPlan(plan, AP, { ici = true, max = 6 } = {}) {
    const p = AP && AP.plans ? AP.plans[plan] : null, op = D.parId.get(Number(plan)), out = [];
    if (ici && op && !(p && p.lien === "bop")) {
      const vj = nb(op.vj) && op.vj > 0 ? `, ${fmtQ(op.vj)} vendu${op.vj >= 2 ? "s" : ""} par jour` : "";
      out.push({ t: "Hôtel des ventes", h: op.st > 0 && nb(op.pl) ? `<a href="#/objet/${op.id}">en vente ici</a> : ${fmtN(op.st)} en vente, à partir de <b>${esc(prixTexte(op.pl))}</b>${vj}.`
        : `<a href="#/objet/${op.id}">déjà vu ici</a>, aucun en vente au dernier relevé${nb(op.mv7) ? `, médiane vendue ${esc(prixTexte(op.mv7))}` : ""}${vj}.` });
    }
    if (!p) return out;
    const rep = repTexte(p.rep);
    /* Un marchand que Wowhead donne hostile aux deux camps (Dala Fairmaw de Barkskin Burrow, Gorhak le centaure de
       Désolace) se gagne par la réputation : la ligne n'est hors de portée d'aucun camp en particulier, donc pas grisée.
       La réputation exigée en rouge dit la condition quand le relevé la connaît, « hostile par défaut » sinon. */
    const parRep = (a, h) => { const s = sertCamp(a, h); return !s.a && !s.h; };
    /* Tri : les marchands du camp du lecteur, puis le prix en pièces, ou l'équivalent en or d'un coût hors pièces
       quand il se chiffre (Faveur au cours des caisses, objet exigé en vente ici), les autres ensuite. */
    const mm = (p.marchands || []).map(([id, a, h, nom, z, stock, prix, cout]) => { const c = coutMarchand(prix, cout, AP, plan);
      return { id, a, h, nom, z, stock, cout: c.h, tri: prix > 0 ? prix : c.or ?? Infinity, hors: !parRep(a, h) && pasPourMoi(a, h), camp: parRep(a, h) ? (rep ? "" : "hostile par défaut aux deux camps") : campServi(a, h) }; })
      .sort((x, y) => x.hors - y.hors || x.tri - y.tri || String(x.nom).localeCompare(String(y.nom)));
    for (const m of mm.slice(0, max)) out.push({ t: "Marchand", hors: m.hors, h: [lienExt(WHN(m.id), m.nom || "marchand " + m.id), esc(zoneFr(AP, m.z)), m.camp, rep ? `<span class="rep">${esc(rep)}</span>` : "", m.cout,
      nb(m.stock) && m.stock > 0 ? `stock limité${NBSP}: ${fmtN(m.stock)}` : ""].filter(Boolean).join(", ") + "." });
    if (mm.length > max) { const r = mm.slice(max), n = r.filter((m) => !m.hors).length;
      out.push({ t: "", hors: !n, h: `et ${fmtN(r.length)} autre${r.length > 1 ? "s" : ""} marchand${r.length > 1 ? "s" : ""}${monCamp !== "tous" ? `, dont ${fmtN(n)} pour votre camp` : ""} (${lienExt(WH(plan) + "#sold-by", "liste sur Wowhead")}).` }); }
    /* Un marchand payé en Faveur de marchand : la page qui liste tout ce que la Faveur achète. */
    if ((p.marchands || []).some((m) => ((m[7] && m[7].monnaies) || []).some(([idM]) => Number(idM) === FAVEUR_ID)))
      out.push({ t: "Faveur", h: `<a href="#/faveur">Tout ce que la Faveur de marchand achète</a> : les plans des marchands à Faveur, leur coût et ce que vaut leur produit ici.` });
    for (const [id, side, nom] of p.quetes || []) out.push({ t: "Quête", hors: side === 1 ? monCamp === "horde" : side === 2 ? monCamp === "alliance" : false,
      h: `${lienExt(WHQ(id), nom || "quête " + id)}${side === 1 ? ", Alliance seulement" : side === 2 ? ", Horde seulement" : side === 3 ? ", les deux camps" : ""}.` });
    /* Un objet seulement en butin n'a pas eu sa fiche visitée : la liste Wowhead dit qu'il tombe, sans le compte (codes). */
    const codes = p.codes || [];
    if (p.butin > 0) out.push({ t: "Butin", h: `lâché par ${fmtN(p.butin)} monstre${p.butin > 1 ? "s" : ""} (${lienExt(WH(plan) + "#dropped-by", "liste sur Wowhead")}).` });
    else if (codes.includes(2)) out.push({ t: "Butin", h: `lâché par des monstres (${lienExt(WH(plan) + "#dropped-by", "liste sur Wowhead")}).` });
    const au = (p.autres || []).map((k) => AUTRES_FR[k]).filter(Boolean);
    if (codes.includes(16) && !(p.autres || []).includes("pick-pocketed-from")) au.push(AUTRES_FR["pick-pocketed-from"]);
    if (codes.includes(21) && !(p.autres || []).length) au.push("autre source, coffre, pêche ou objet à ouvrir");
    if (codes.includes(1)) au.push("fabriqué par un métier");
    if (au.length) out.push({ t: "Aussi", h: `${esc(au.join(", "))} (${lienExt(WH(plan), "fiche sur Wowhead")}).` });
    return out;
  }
  /* Sources de complément (data/apprendre.json, clé complements, 04/12/2026) : ce que nos relevés automatiques de Wowhead
     Forever ne donnaient pas, relevé page par page (skillup/sources-complement.json de la chaîne) : la quête qui enseigne
     la recette, le formateur réservé à une spécialité, le coffre, le monstre, l'objet du décor. Une source connue des
     seuls commentaires de Wowhead le dit : elle reste à vérifier en jeu. */
  /* Lot 5 (05/12/2026) : « à vérifier en jeu » devient une étiquette ambre, sur la ligne comme sur la fiche. */
  const AVJ = '<span class="etq-v" title="Relevé hors du jeu (Wowhead, un addon), pas encore confirmé en jeu">à vérifier en jeu</span>';
  const CPL_T = { quete: "Quête", formateur: "Formateur", objet_monde: "Dans le monde", coffre: "Coffre", butin: "Butin" };
  const WHP = (page) => `https://www.wowhead.com/forever/${page}`;
  function lignesComplement(spell, AP) {
    const l = (AP && AP.complements && AP.complements[spell]) || [];
    return l.map((c) => {
      const hors = c.camp === "horde" ? monCamp === "alliance" : c.camp === "alliance" ? monCamp === "horde" : false;
      const parts = [c.wowhead ? lienExt(WHP(c.wowhead), c.nom || c.wowhead) : esc(c.nom || "source")];
      if (c.lieu) parts.push(esc(ZONES_FR[c.lieu] || c.lieu));
      parts.push(c.camp === "horde" ? "Horde seulement" : c.camp === "alliance" ? "Alliance seulement" : "les deux camps");
      if (c.specialite) parts.push(`<span class="rep">réservé à la spécialité ${esc(c.specialite)}</span>`);
      if (Array.isArray(c.quete_avant)) parts.push(`après la quête ${lienExt(WHP(c.quete_avant[0]), c.quete_avant[1] || c.quete_avant[0])}`);
      if (nb(c.taux)) parts.push(`${esc(String(c.taux).replace(".", ","))}${NBSP}% des cas relevés par Wowhead`);
      if (c.condition) parts.push(esc(c.condition));
      const pl = Array.isArray(c.plan) ? c.plan : null, dejaDit = pl && AP.plans && AP.plans[pl[0]] && AP.plans[pl[0]].lien === "bop";
      return { t: CPL_T[c.type] || "Source", hors, h: `${parts.join(", ")}.${pl && pl[2] && !dejaDit ? " L'objet obtenu est <b>lié quand ramassé</b>." : ""}${c.preuve === "commentaires" ? ` ${AVJ} <span class="nd">D'après les commentaires de Wowhead, sans tableau qui le confirme.</span>` : ""}` };
    }).sort((x, y) => x.hors - y.hors);
  }
  /* Une recette sourcée à la main (data/etoiles.json, clé sourcees) n'est plus « source inconnue » : le verdict du relevé
     automatique reste dans les données, l'étiquette et l'avis de camp se taisent. */
  const sourcee = (spell) => { const l = D.etoiles && D.etoiles.sourcees; return Array.isArray(l) && l.includes(String(spell)); };
  const campVu = (camp, spell) => (camp === "inconnu" && sourcee(spell) ? null : camp);
  const campVuPlan = (pc) => (pc.camp === "inconnu" && (pc.recettes || []).some(([s]) => sourcee(s)) ? null : pc.camp);
  /* Chemins pour apprendre une recette : [{ t: étiquette, h: texte en HTML, hors: hors de portée du camp du lecteur }]. */
  function cheminsRecette(spell, AP, metier, niveau, opts = {}) {
    const r = AP && AP.recettes ? AP.recettes[spell] : null;
    if (!r) return [];
    const [fc, fn, plan, pn, mode] = r, m = metierFr(metier), out = [], so = (AP.sorts || {})[spell] || {};
    if (so.niveau > 1) niveau = so.niveau; /* niveau exigé lu sur Wowhead, quand SkillUp ne le porte pas */
    /* Wowhead dit « sans source » et SkillUp ne donne ni formateur ni objet : la recette n'est tenue pour connue d'office
       que si les étoiles la classent en recette de départ ; sinon la page dit seulement que la source n'est pas relevée. */
    const cpl = lignesComplement(spell, AP);
    if (mode === "aucune_source" && cpl.length) out.push(...cpl);
    else if (mode === "aucune_source") { const ne = etoilesDe(spell);
      out.push(ne && ne[1] === "non_relevee" ? { t: "Source non relevée", h: `nos relevés ne lui donnent ni formateur ni objet qui l'enseigne${niveau > 1 ? ` (${esc(m)} ${fmtN(niveau)} pour la fabriquer)` : ""}. ${AVJ}` }
        : { t: "Connue d'office", h: `acquise en apprenant le métier${niveau > 1 ? ` (${esc(m)} ${fmtN(niveau)} pour la fabriquer)` : ""} : ni formateur à payer, ni objet à trouver.` }); }
    if (fc != null || fn != null) out.push({ t: "Formateur", h: `chez un formateur ${esc(deMetier(m))}${nb(fc) ? (fc > 0 ? `, <b>${esc(prixTexte(fc))}</b>` : ", gratuit") : ""}${nb(fn) && fn > 0 ? `, ${esc(m)} ${fmtN(fn)}` : ""}.` });
    if (mode === "formateur" && (so.formateurs || []).length) {
      const ff = so.formateurs.map(([id, nom, a, h, z]) => ({ id, nom, a, h, z, hors: pasPourMoi(a, h) })).sort((x, y) => String(x.nom).localeCompare(String(y.nom)));
      const miens = ff.filter((f) => !f.hors), autres = ff.filter((f) => f.hors), nmax = opts.court ? 3 : 8;
      const un = (f) => { const z = zoneFr(AP, f.z), c = monCamp === "tous" ? campServi(f.a, f.h) : ""; return `${lienExt(WHN(f.id), f.nom || "formateur " + f.id)}${z || c ? ` (${esc([z, c].filter(Boolean).join(", "))})` : ""}`; };
      if (miens.length) out.push({ t: "Formateur", h: `${niveau > 1 ? `à partir ${esc(deMetier(m))} ${fmtN(niveau)}, ` : ""}chez ${miens.slice(0, nmax).map(un).join(", ")}${miens.length > nmax ? ` et ${fmtN(miens.length - nmax)} autre${miens.length - nmax > 1 ? "s" : ""}` : ""}.` });
      if (autres.length) out.push({ t: miens.length ? "" : "Formateur", hors: true, h: `${fmtN(autres.length)} formateur${autres.length > 1 ? "s ne servent" : " ne sert"} que ${CAMPS_DE[monCamp === "horde" ? "alliance" : "horde"]}${miens.length ? "" : ` : ${autres.slice(0, nmax).map(un).join(", ")}`}.` });
    }
    const parObjet = (pid, nomP, niv) => {
      const p = (AP.plans || {})[pid], nomPlan = (p && p.nom) || nomP || "objet " + pid, mot = motPlan(metier, nomPlan), op = D.parId.get(Number(pid));
      out.push({ t: mot, h: `${op ? `<a href="#/objet/${op.id}">${esc(nomPlan)}</a>` : lienExt(WH(pid), nomPlan)}${niv > 1 ? `, à apprendre à partir ${esc(deMetier(m))} ${fmtN(niv)}` : ""}${p && p.lien === "bop" ? `. <b>Lié quand ramassé</b> : il ne s'achète pas à un joueur` : ""}.` });
      const cc = cheminsPlan(pid, AP, { ici: true, max: opts.court ? 2 : 6 });
      if (cc.length) out.push(...cc);
      else if (!cpl.length) out.push({ t: "Source", h: p ? "aucune source connue de Wowhead Forever : ni marchand, ni quête, ni butin, et jamais vu à cet hôtel des ventes." : "fiche de l'objet absente du relevé, et jamais vu à cet hôtel des ventes." });
    };
    if (mode === "objet") for (const [pid, nomP] of so.objets || []) parObjet(pid, nomP, niveau);
    if (plan != null) parObjet(plan, null, pn);
    if (mode !== "aucune_source" && cpl.length) out.push(...cpl); /* sources de complément, après l'objet qui enseigne la recette */
    return out;
  }
  const blocApprendre = (lignes, titre = "Comment apprendre cette recette", cleAide = "apprendre", suffixe = "") => !lignes.length ? "" :
    `<section class="appr" aria-label="${esc(titre)}"><h2>${esc(titre)} ${aide(cleAide)}${suffixe}</h2><ul class="appr-l">${lignes.map((x, i) =>
      `<li${x.tete ? ' class="appr-tete"' : x.large ? ' class="appr-large" style="display:block"' : x.hors ? ' class="hors" title="Hors de portée de votre camp (réglage « Mon camp » de l\'artisanat)"' : ""}>${x.large ? `<div class="appr-b">${x.h}</div>` : `<span class="appr-t">${i && !x.tete && lignes[i - 1].t === x.t ? "" : esc(x.t)}</span><span>${x.h}</span>`}</li>`).join("")}</ul></section>`;
  /* ---- Étoiles de difficulté d'une recette (data/etoiles.json, 03/12/2026, demande d'Emmanuel : « identifier par métier
     ce qui est rentable à craft par ordre de difficulté », 5 étoiles pour un patron difficile à obtenir, 1 étoile pour
     ce qui s'apprend au formateur). La note est celle d'OBTENIR la recette, calculée par etoiles.py : chaque chemin vaut
     sa plus forte exigence, le chemin le plus simple ouvert au camp du lecteur l'emporte. Une note : [étoiles, code du
     chemin retenu, prix en cuivre ou null, détail]. Trois lectures par recette (Horde, Alliance, les deux camps), une
     seule quand elles sont identiques. Fichier facultatif : sans lui, l'onglet Artisanat garde sa liste à plat. ---- */
  const DIFF_LIB = { 1: "Au formateur", 2: "Achat simple", 3: "Un effort", 4: "Long", 5: "Rare", 0: "Non classées" };
  const etoilesLu = (d) => d && d.recettes && typeof d.recettes === "object" && Array.isArray(d.camps) ? d : null;
  const etoilesDe = (spell) => { const E = D.etoiles, n = E && E.recettes[spell]; if (!Array.isArray(n) || !n.length) return null; const i = E.camps.indexOf(monCamp); return n.length > 1 && i > 0 && n[i] ? n[i] : n[0]; };
  const etoilesHtml = (e) => e > 0 ? `<span class="et" role="img" aria-label="Difficulté ${e} sur 5, ${esc(DIFF_LIB[e].toLowerCase())}" title="Difficulté d'obtenir la recette : ${e} sur 5, ${esc(DIFF_LIB[e].toLowerCase())}">${"★".repeat(e)}<i>${"★".repeat(5 - e)}</i></span>` : '<span class="et nc">non classée</span>';
  /* Prix en peu de mots, pour une ligne de chemin : 4 po 49, 100 po, 49 pa, 7 pa 36. */
  const prixCourt = (c) => {
    if (!nb(c)) return VIDE;
    c = Math.round(Math.abs(c)); const po = Math.floor(c / 10000), pa = Math.floor((c % 10000) / 100), pc = c % 100;
    return po ? `${po.toLocaleString("fr-FR")}${NBSP}po${pa && po < 1000 ? " " + p2(pa) : ""}` : pa ? `${pa}${NBSP}pa${pc && pa < 10 ? " " + p2(pc) : ""}` : `${pc}${NBSP}pc`;
  };
  /* Plan acheté à l'hôtel des ventes (04/12/2026, retour d'usage de CB4-EXP : « le lecteur qui clique ne trouve pas le
     plan à ce prix ») : la ligne affiche le plancher du moment, que porte le détail de la note [objet, plancher, stock].
     La médiane vendue des 7 jours, qui fixe la note parce qu'elle ne saute pas avec une annonce isolée, n'est rappelée
     que si l'une vaut au moins ECART_HV fois l'autre. */
  const ECART_HV = 1.5;
  /* Le chemin retenu, en une ligne : ce qu'il faut faire pour apprendre la recette. HTML. */
  const cheminCourt = (n, metier) => {
    if (!n) return "";
    const [, code, prix, d] = n, mot = (MOT_METIER[metier] || "Recette").toLowerCase(), p = nb(prix) && prix > 0 ? `, ${esc(prixCourt(prix))}` : "";
    const nomObj = ([nom, , id]) => { const oc = D.parId.get(Number(id)); return oc ? oc.nom : nom; };
    switch (code) {
      case "formateur": return `formateur${p}`;
      case "depart": return "recette de départ, connue avec le métier";
      case "marchand": return `marchand${d ? " " + esc(d) : ""}${p || ", prix non relevé"}`;
      case "stock": return `marchand${d && d[0] ? " " + esc(d[0]) : ""}, stock limité${p}`;
      case "hv": {
        const id = d && Number(d[0]), pl = d ? Number(d[1]) : 0, t = `${mot} à l'hôtel des ventes`, lien = D.parId.has(id) ? `<a href="#/objet/${id}">${t}</a>` : t, med = nb(prix) && prix > 0;
        if (!(pl > 0)) return `${lien}${med ? `, autour de ${esc(prixCourt(prix))}` : ""}`;
        return `${lien}, à partir de ${esc(prixCourt(pl))}${med && (pl >= ECART_HV * prix || prix >= ECART_HV * pl) ? ` (vendu autour de ${esc(prixCourt(prix))} sur 7${NBSP}jours)` : ""}`;
      }
      case "hv_vide": return `${mot} déjà vu à l'hôtel des ventes, aucun en vente${nb(prix) && prix > 0 ? `, autour de ${esc(prixCourt(prix))}` : ""}`;
      case "faveur": return `<a href="#/faveur">Faveur de marchand</a>, ${fmtN(d)}${NBSP}points${nb(prix) && prix > 0 ? `, environ ${esc(prixCourt(prix))}` : ""}`;
      case "reputation": return esc(repTexte(d)) + p;
      case "quete": return `quête${d ? ` « ${esc(d)} »` : ""}`;
      case "objets": return `${(d || []).map((x) => `${fmtN(x[1])}${NBSP}× ${esc(nomObj(x))}`).join(" et ")} à remettre à un marchand`;
      case "monnaie": return (d || []).map(([nom, q]) => `${fmtN(q)}${NBSP}${esc(MONNAIES_FR[nom] || nom)}`).join(" et ");
      case "hostile": return `marchand${d ? " " + esc(d) : ""}, hostile par défaut`;
      case "coffre": return esc((d || []).map((k) => AUTRES_FR[k] || "autre source").join(", "));
      case "butin_lie": return `butin lié${d > 0 ? `, ${fmtN(d)} monstre${d > 1 ? "s" : ""}` : ""}`;
      case "butin": return `butin, ${mot} jamais vu à l'hôtel des ventes`;
      case "non_relevee": return "source non relevée, ni formateur ni objet";
      case "autre_camp": return `hors de portée de ${CAMPS_DE[monCamp] || "ce camp"}`;
      case "inconnue": return "aucune source connue";
      case "absente": return "recette absente de nos relevés";
      default: return "";
    }
  };
  /* Ce que veut dire un niveau, avec les seuils du jour (site.etoiles de la chaîne). Texte simple. */
  const diffAide = (e) => {
    const s = (D.etoiles && D.etoiles.seuils) || {}, o = Array.isArray(s.or) && s.or.length === 3 ? s.or : [50000, 500000, 5000000], rep = s.reputation || {};
    const rangs = (n) => Object.keys(RANGS_FR).filter((k) => k !== "Neutral" && rep[k] === n).map((k) => RANGS_FR[k]).join(" ou ");
    const r = (n) => rangs(n) ? `une réputation ${rangs(n)}, ` : "";
    return { 1: "La recette s'apprend au formateur, ou c'est une recette de départ connue avec le métier.",
      2: `Un marchand la vend en pièces et sans condition, ou elle se trouve à cet hôtel des ventes pour ${prixCourt(o[0])} au plus.`,
      3: `Il faut une quête, de la Faveur de marchand, un marchand à stock limité, ${r(3)}ou de ${prixCourt(o[0])} à ${prixCourt(o[1])} à l'hôtel des ventes.`,
      4: `Il faut ${r(4)}une autre monnaie ou des objets à remettre, un coffre, un butin lié lâché par plusieurs monstres, ou de ${prixCourt(o[1])} à ${prixCourt(o[2])} à l'hôtel des ventes.`,
      5: `Il faut ${r(5)}un butin lié d'un seul monstre, un butin jamais vu à cet hôtel des ventes, ou plus de ${prixCourt(o[2])} à l'hôtel des ventes.`,
      0: "Aucune source connue, ou source non relevée : ni formateur ni objet qui l'enseigne dans nos relevés." }[e] || "";
  };
  /* Page Méthode : les seuils du jour, et la part de recettes rentables par niveau (texte simple, artisanat sans remise). */
  const etoilesMethode = (art) => {
    const E = D.etoiles, s = E && E.seuils; if (!s || !Array.isArray(s.or) || s.or.length !== 3) return "";
    const mots = ["", "une étoile", "deux étoiles", "trois étoiles", "quatre étoiles", "cinq étoiles"], rep = s.reputation || {};
    const rangs = [3, 4, 5].map((e) => { const l = Object.keys(RANGS_FR).filter((k) => k !== "Neutral" && rep[k] === e).map((k) => RANGS_FR[k]); return l.length ? `${l.join(" et ")} ${l.length > 1 ? "valent" : "vaut"} ${mots[e]}` : ""; }).filter(Boolean);
    const n = [0, 0, 0, 0, 0, 0], r = [0, 0, 0, 0, 0, 0];
    if (art) for (const x of tab(art.colonnes, art.lignes)) { const nt = etoilesDe(x.spell), e = nt ? nt[0] : 0; if (x.etat !== "non_chiffrable") { n[e]++; if (x.etat === "rentable") r[e]++; } }
    const parts = [1, 2, 3, 4, 5].filter((e) => n[e]).map((e) => `${fmtN(100 * r[e] / n[e])}${NBSP}% à ${mots[e]}`);
    return `Seuils du jour : un plan acheté à cet hôtel des ventes vaut deux étoiles jusqu'à ${prixCourt(s.or[0])}, trois jusqu'à ${prixCourt(s.or[1])}, quatre jusqu'à ${prixCourt(s.or[2])}, cinq au-delà.${rangs.length ? ` Réputation : ${rangs.join(", ")}.` : ""}${parts.length ? ` Recettes chiffrées qui sont rentables aujourd'hui, lues pour ${monCamp === "tous" ? "les deux camps" : CAMPS_DE[monCamp]} : ${parts.join(", ")}.` : ""}`;
  };
  /* À côté du titre « Comment apprendre cette recette » : la note et le chemin retenu. */
  const suffixeDiff = (spell, metier) => {
    const n = etoilesDe(spell); if (!n) return "";
    const ch = cheminCourt(n, metier), lib = n[0] ? esc(DIFF_LIB[n[0]]) : "";
    return `<span class="appr-et">${etoilesHtml(n[0])}${!n[0] ? (ch ? " : " + ch : "") : n[1] === "formateur" ? " " + ch.replace(/^formateur/, lib) : ` ${lib}, ${ch}`}</span>`;
  };
  /* ---- Rang par spécialisation au niveau 60 (data/bis.json, 02/12/2026) : les listes de l'addon Naowh Forever, lues
     comme l'addon les montre à un personnage de la Horde. Fichier facultatif : sans lui, rien de tout cela ne s'affiche.
     Une ligne de D.bis.objets[id] : [index de spécialisation, emplacement, rang, taille de la liste, avant raid]. ---- */
  const bisLu = (d) => d && d.source && Array.isArray(d.specs) && Array.isArray(d.classes) && d.objets && typeof d.objets === "object" ? { ...d, classesFr: Object.fromEntries(d.classes) } : null;
  const BIS_BANDES = [[1, "b1", "BiS"], [5, "b5", "top 5"], [15, "b15", "top 15"], [20, "b20", "top 20"], [Infinity, "b99", "au-delà du top 20"]];
  const bisBande = (r) => BIS_BANDES.find(([m]) => r <= m);
  const bisSpec = (i) => { const s = D.bis.specs[i]; return s ? `${D.bis.classesFr[s.classe] || s.classe} ${s.nom}` : "spécialisation " + i; };
  const bisEmp = (e) => String((D.bis.emplacements || {})[e] || "emplacement " + e).toLowerCase();
  /* Filtre des listes : "" (aucun), "tous" (tout objet classé), "c-DRUID" (une classe) ou la clé d'une spécialisation. */
  const bisFiltre = (v) => !D.bis || !v ? "" : v === "tous" ? v : v.startsWith("c-") ? (D.bis.classesFr[v.slice(2)] ? v : "") : D.bis.specs.some((s) => s.cle === v) ? v : "";
  function bisDe(id, f) {
    const l = (D.bis && D.bis.objets[id]) || [];
    if (!f || f === "tous") return l;
    const c = f.startsWith("c-") ? f.slice(2) : null;
    return l.filter(([s]) => { const sp = D.bis.specs[s]; return sp && (c ? sp.classe === c : sp.cle === f); });
  }
  const bisRang = (id, f) => { const l = bisDe(id, f); return l.length ? l[0][2] : Infinity; };
  function optionsBis(f) {
    const sel = (v) => (v === f ? " selected" : "");
    return `<option value="">Indifférent</option><option value="tous"${sel("tous")}>Tout objet classé</option>` + D.bis.classes.map(([c, nom]) =>
      `<optgroup label="${esc(nom)}"><option value="c-${esc(c)}"${sel("c-" + c)}>${esc(nom)}, toutes spécialisations</option>${D.bis.specs.filter((s) => s.classe === c).map((s) =>
        `<option value="${esc(s.cle)}"${sel(s.cle)}>${esc(nom)} ${esc(s.nom)}</option>`).join("")}</optgroup>`).join("");
  }
  /* Pastille des listes et de la fiche : le meilleur rang, sa spécialisation, et le nombre d'autres classements. */
  function etqBis(id, f) {
    const l = bisDe(id, f); if (!l.length) return "";
    const [s, , r] = l[0], dit = ([s2, e, r2, n]) => `n° ${r2} sur ${n} (${bisEmp(e)}) pour ${bisSpec(s2)}`;
    return `<span class="etq-b ${bisBande(r)[1]}" title="${esc(`Niveau 60 : ${l.slice(0, 6).map(dit).join(" ; ")}${l.length > 6 ? ` ; et ${l.length - 6} autres` : ""}. Listes de l'addon ${D.bis.source.nom}.`)}">${r === 1 ? "BiS" : `n°${NBSP}${r}`} · ${esc(bisSpec(s))}${l.length > 1 ? ` +${l.length - 1}` : ""}</span>`;
  }
  /* Bloc de la fiche : une ligne par spécialisation qui classe l'objet, du meilleur rang au moins bon. */
  function blocBis(o) {
    if (!D.bis) return "";
    const l = bisDe(o.id), src = D.bis.source;
    if (!l.length) return o.classe === "Armure" || o.classe === "Arme" ? `<p class="bis-abs">Absent des listes d'équipement de niveau 60 : aucune des ${fmtN(D.bis.specs.length)} spécialisations ne le classe. ${aide("bis")}</p>` : "";
    const li = ([s, e, r, n, av]) => `<li><span class="appr-t">${esc(bisSpec(s))}</span><span><b>n°${NBSP}${fmtN(r)}</b> sur ${fmtN(n)}, ${esc(bisEmp(e))} <span class="etq-b ${bisBande(r)[1]}">${bisBande(r)[2]}</span>${av && r > 1 ? `<span class="bis-pre">retenu avant raid par l'addon</span>` : ""}</span></li>`;
    const nmax = 6, suite = l.slice(nmax), pl = suite.length > 1 ? "s" : "", t = "Rang par spécialisation au niveau 60";
    const etendue = suite.length ? (suite[0][2] === suite[suite.length - 1][2] ? `au n°${NBSP}${fmtN(suite[0][2])}` : `du n°${NBSP}${fmtN(suite[0][2])} au n°${NBSP}${fmtN(suite[suite.length - 1][2])}`) : "";
    return `<section class="appr bis" aria-label="${t}"><h2>${t} ${aide("bis")}</h2><ul class="appr-l">${l.slice(0, nmax).map(li).join("")}</ul>${suite.length ? `<details><summary>${fmtN(suite.length)} autre${pl} classement${pl}, ${etendue}</summary><ul class="appr-l">${suite.map(li).join("")}</ul></details>` : ""}
      <p class="bis-src">Listes d'équipement de niveau 60, avant raid, de l'addon <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.nom)}</a> ${esc(src.version)}, relevées le ${esc(dateFr(src.extrait))} et lues pour un personnage de la Horde.</p></section>`;
  }
  const p2 = (n) => String(n).padStart(2, "0");
  /* Prix en texte simple (attributs, étiquettes) : 8 po 55 pa 99 pc. */
  function prixTexte(c) {
    if (!nb(c)) return VIDE;
    c = Math.round(c); const neg = c < 0 ? "-" : ""; c = Math.abs(c);
    const po = Math.floor(c / 10000), pa = Math.floor((c % 10000) / 100), pc = c % 100;
    if (po) return `${neg}${po.toLocaleString("fr-FR")} po ${p2(pa)} pa${po < 100 ? " " + p2(pc) + " pc" : ""}`;
    return pa ? `${neg}${pa} pa ${p2(pc)} pc` : `${neg}${pc} pc`;
  }
  /* Prix en pièces : nombre puis pastille or, argent, cuivre. Au-delà de 100 pièces d'or, le cuivre n'est plus affiché. */
  function pieces(c) {
    if (!nb(c)) return ND;
    c = Math.round(c); const neg = c < 0; c = Math.abs(c);
    const po = Math.floor(c / 10000), pa = Math.floor((c % 10000) / 100), pc = c % 100, m = [];
    if (po) { m.push([po.toLocaleString("fr-FR"), "or"], [p2(pa), "ar"]); if (po < 100) m.push([p2(pc), "cu"]); }
    else if (pa) m.push([String(pa), "ar"], [p2(pc), "cu"]);
    else m.push([String(pc), "cu"]);
    const t = prixTexte(neg ? -c : c);
    return `<span class="prix${neg ? " moins-t" : ""}" role="img" aria-label="${t}" title="${t}">${neg ? "-" : ""}${m.map(([n, k]) => `<span>${n}</span><i class="p ${k}"></i>`).join("")}</span>`;
  }
  /* Gros montants, arrondis : pièces d'or dès 1 po, sinon argent ou cuivre. */
  function montant(c) {
    if (!nb(c)) return ND;
    const a = Math.abs(c);
    const [txt, k, nom] = a >= 1000000 ? [fmtN(c / 10000), "or", "pièces d'or"] : a >= 10000 ? [fmtN(c / 10000, 1), "or", "pièces d'or"] : a >= 100 ? [fmtN(c / 100), "ar", "pièces d'argent"] : [fmtN(c), "cu", "pièces de cuivre"];
    return `<span class="prix${c < 0 ? " moins-t" : ""}" role="img" aria-label="${txt} ${nom}" title="${prixTexte(c)}"><span>${txt}</span><i class="p ${k}"></i></span>`;
  }
  /* Variation : couleur et signe, toujours les deux. lib : libellé court de la fenêtre (« 14 j »). */
  function variation(t, lib, titre) {
    if (!nb(t)) return `<span class="var nd">${VIDE}</span>`;
    const p = Math.round(100 * t), suf = lib ? `<small>${esc(lib)}</small>` : "", ti = titre ? ` title="${esc(titre)}"` : "";
    if (p === 0) return `<span class="var"${ti}>0${NBSP}%${suf}</span>`;
    return p > 0 ? `<span class="var plus"${ti}><i aria-hidden="true">▲</i>+${fmtN(p)}${NBSP}%${suf}</span>` : `<span class="var moins"${ti}><i aria-hidden="true">▼</i>-${fmtN(Math.abs(p))}${NBSP}%${suf}</span>`;
  }
  const pctTxt = (t) => nb(t) ? Math.round(100 * t) + NBSP + "%" : VIDE;
  /* Jauge d'écoulement : part vendue (claire) sur ce qui a été déposé (sombre). */
  function jauge(t) {
    if (!nb(t)) return `<div class="ecoul" title="non calculé sous 20 unités déposées"><b class="nd">${VIDE}</b></div>`;
    const p = Math.round(100 * t);
    return `<div class="ecoul" title="${p} unités vendues pour 100 déposées"><span class="jauge"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></span><b>${p}${NBSP}%</b></div>`;
  }
  const LOUPE = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.4"/><path d="M10.3 10.3 14 14"/></svg>';
  const ETOILE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.6l2.3 4.7 5.2.8-3.8 3.6.9 5.2L10 14.4l-4.6 2.5.9-5.2L2.5 8.1l5.2-.8z"/></svg>';
  /* Mini-courbe : une ligne, point final marqué. Les valeurs nulles sont sautées. */
  function mini(vals, o = {}) {
    const w = o.w || 108, h = o.h || 30, pad = 4, couleur = o.couleur || C.med;
    const pts = vals.map((v, i) => [i, v]).filter(([, v]) => v != null);
    if (pts.length < 2) return "";
    const lo = Math.min(...pts.map((q) => q[1])), hi = Math.max(...pts.map((q) => q[1]));
    const x = (i) => pad + i * (w - 2 * pad) / (vals.length - 1);
    const y = (v) => hi === lo ? h / 2 : pad + (hi - v) * (h - 2 * pad) / (hi - lo);
    const d = pts.map(([i, v], k) => (k ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1)).join(" ");
    const [li, lv] = pts[pts.length - 1], lab = esc(o.label || "Évolution");
    return `<svg class="mini" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${lab}"><title>${lab}</title><path d="${d}" fill="none" stroke="${couleur}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(li).toFixed(1)}" cy="${y(lv).toFixed(1)}" r="2.6" fill="${couleur}" stroke="var(--bg-1)" stroke-width="1.5"/></svg>`;
  }

  // ------------------------------------------------------- textes de méthode
  /* Chaque texte sert deux fois : dans la bulle « ? » de l'écran concerné et dans la page #/methode. */
  const AIDES = {
    ventes: ["Ventes estimées", "Une vente est estimée quand une annonce disparaît entre deux photos horaires de l'hôtel des ventes, hors retraits probables et annonces expirées. L'API ne dit pas ce qui se passe entre deux photos : ce sont des estimations, pas un relevé des transactions."],
    mediane: ["Prix vendu", "La médiane vendue, dans les mots de la chaîne de collecte, de l'addon et des signaux. La moitié des unités vendues sont parties à ce prix ou moins. Dans une liste, c'est la médiane des ventes estimées de la période choisie ; sur une fiche, celle des 7 derniers jours."],
    plancher: ["Le moins cher en vente", "Le plancher, dans les mots de la chaîne de collecte. L'annonce la moins chère, en médiane sur les relevés du jour."],
    courbe: ["Prix sur 7 jours", "La mini-courbe trace la médiane vendue de chaque jour. Le pourcentage compare la dernière valeur connue à la première valeur connue de cette même fenêtre : il se lit avec la courbe, quelle que soit la période choisie."],
    tendance: ["Tendance", "Médiane vendue du dernier jour comparée à la médiane vendue des 7 derniers jours."],
    ecoulement: ["Part vendue", "L'écoulement, dans les mots de la chaîne de collecte : unités vendues pour 100 déposées sur la période, soit « N % de ce qui est posté se vend ». La barre claire est la part vendue, la barre sombre ce qui a été déposé. Au-dessus de 100 %, le stock se vide : la demande est plus forte que l'offre. Non calculé sous 20 unités déposées."],
    stock: ["Heures de stock", "Ce qui est en vente en fin de journée, rapporté aux ventes par heure. Sous 3 heures, le stock part avant le soir : c'est le moment de poster."],
    soutenu: ["Ventes soutenues", "Ne garde que les objets qui se vendent assez pour qu'une variation ait un sens : au moins 150 unités et 300 pièces d'or par jour sur 7 jours, munitions exclues. C'est le filtre de la page Marché (ce qui monte, baisse ou manque) et du bloc « Ça se tend » de l'accueil."],
    or: ["Or échangé", "Somme des ventes estimées d'une journée, de minuit à minuit, heure de Paris. Le grand chiffre est la journée en cours : elle n'est pas finie et grossit à chaque relevé, une fois par heure. Elle est comparée à la veille arrêtée à la même heure, et seulement si les deux journées ont le même nombre de relevés. Le rappel dessous donne la dernière journée complète, comparée à la journée complète qui la précède : les journées de collecte incomplète sont écartées de cette comparaison."],
    h24: ["Dernières 24 heures", "Or et unités des ventes estimées sur les 24 heures qui précèdent la dernière photo."],
    annonces: ["Annonces en vente", "Annonces et objets différents relevés à la dernière photo de l'hôtel des ventes."],
    suivis: ["Objets suivis", "Objets vus au moins une fois à l'hôtel des ventes depuis le début de la collecte."],
    monte: ["Ce qui monte, ce qui baisse", "Variation du prix médian vendu entre le début et la fin de la mini-courbe. Seuls les objets aux ventes soutenues sont classés : 150 unités et 300 pièces d'or par jour au moins, munitions exclues. Une baisse marquée sur un objet qui se vend beaucoup signale souvent une offre qui arrive en masse."],
    monteJ: ["Ce qui monte, ce qui baisse", "Médiane vendue du dernier jour comparée à la médiane vendue des 7 derniers jours. Seuls les objets aux ventes soutenues sont classés : 150 unités et 300 pièces d'or par jour au moins, munitions exclues."],
    manque: ["Ce qui manque", "Les objets aux ventes soutenues qui ont le moins d'heures de stock, sous 6 heures. Un objet affiché à 0 h alors qu'il lui reste du stock en vente est ignoré : c'est un artefact de mesure, pas une pénurie."],
    mes: ["Favoris", "Les objets que vous marquez de l'étoile, depuis une liste ou une fiche. Ils s'affichent aussi sous le champ de recherche dès que vous le touchez, après vos dix dernières recherches. Tout est enregistré dans ce navigateur seulement : rien n'est envoyé, et un autre appareil aura sa propre liste."],
    metiers: ["Mes métiers", "Vos métiers règlent l'accueil (ce que vous ramassez, ce que vous savez fabriquer) et préremplissent le filtre de métier d'Artisanat et de Farm. Avec un niveau, l'accueil ne garde que les recettes et les filons à votre portée ; sans niveau, rien n'est filtré. Le choix reste dans ce navigateur : rien n'est envoyé."],
    aVendre: ["À vendre", "Ce que vous ramassez avec vos métiers de récolte, dépeçage et pêche compris, classé par taille du marché (ce que l'objet rapporte par jour à l'ensemble des vendeurs), deux objets par métier ; sans métier de ramassage au profil, le meilleur de tout ce qui se ramasse. En grand, le prix conseillé par la chaîne de collecte, celui de la fiche de l'objet ; la pastille dit en combien de temps il part à ce prix, la ligne du dessous pour combien d'heures poster et à quelles heures les ventes sont les plus fortes. Sans conseil, le prix vendu des 7 jours."],
    aFabriquer: ["À fabriquer", "La meilleure recette de chacun de vos métiers de fabrication, par taille du marché. Une recette n'est retenue que si elle vaut le coup : rentable au prix vendu des 7 jours, une fabrication laisse au moins 10 % de son coût, et son marché pèse au moins 5 pièces d'or par jour, à partager entre tous les vendeurs. Avec un niveau au profil, les recettes au-dessus de ce niveau sont écartées, comme celles réservées à l'autre camp. En grand, ce que laisse une fabrication, commission déduite, votre remise chez les marchands comptée. « Marge fragile » : rentable au prix vendu des 7 jours, à perte au moins cher en vente du moment."],
    verdict: ["Se vend-il ?", "Avec un conseil de la chaîne de collecte, le verdict suit le délai de vente attendu au prix conseillé : « Oui, vite » jusqu'à 4 heures, « Oui, lentement » jusqu'à 24 heures, « Mal » au-delà, ou quand rien ne s'est vendu à ce prix ou plus cher en 7 jours. L'écoulement des 7 jours le borne : sous 40 % d'écoulement, au mieux « Oui, lentement » ; sous 15 %, « Mal ». Sans conseil, le verdict se rabat sur les 7 derniers jours : « Oui, vite » à partir de 24 ventes par jour avec 40 % d'écoulement, « Mal » sous 15 % d'écoulement, « Oui, lentement » entre les deux. Sous une vente par jour, toujours « Mal »."],
    conseil: ["Prix conseillé", "Prix, durée d'annonce et délai calculés par la chaîne de collecte d'après les annonces en vente et les ventes des 7 jours. Le délai compte les unités en vente à votre niveau de prix (à 2 % près, au même prix ou un peu moins cher), plus la vôtre, et les divise par le rythme des seules ventes des 7 jours faites à ce prix ou plus cher (« Ventes à ce prix ou plus »). Être le moins cher ne suffit donc pas : encore faut-il que des acheteurs paient ce prix. La règle appliquée est rappelée sous le prix. Quand les annonces sont plus chères que les ventes (premier quartile des annonces au-dessus de 1,1 fois la médiane vendue), le prix conseillé est ramené à 1,1 fois cette médiane : sur trois jours d'annonces mesurés, une annonce posée au premier quartile se vend une fois sur deux tant qu'il reste à ce niveau, et moins d'une fois sur cinq quand il dépasse 1,5 fois la médiane vendue."],
    pv: ["Prix, stock et volumes par jour", "Médiane vendue : prix médian des ventes estimées du jour. Plancher : l'annonce la moins chère, en médiane sur les relevés du jour. Au milieu, le stock en vente : la médiane des relevés du jour, et en pointillé ce qui restait au dernier relevé de la journée. Dessous, sur le même axe de temps, ce qui a été déposé et ce qui s'est vendu. Un stock qui fond pendant que les ventes tiennent annonce la hausse : voir la carte Tension du marché. Les jours grisés n'ont pas tous leurs relevés. Au clavier : flèches gauche et droite pour lire jour par jour, Échap pour quitter."],
    tension: ["Tension du marché", "Lue sur la dernière journée complète, quatre conditions comptées de 0 à 4 : couverture sous 0,3 jour (ce qui reste en vente en fin de journée, rapporté aux ventes du jour), écoulement d'au moins 50 % (vendus pour 100 déposés), stock de fin de journée sous 70 % de celui de la veille, plancher du jour au-dessus de la médiane vendue. Forte quand l'écoulement tient et que le plancher dépasse la médiane de 10 % : les annonces les moins chères sont absorbées avant la photo suivante. Déjà en hausse quand la médiane du jour dépasse celle de la veille de plus de 5 % : après un saut, le prix retombe plus souvent qu'il ne monte. Mesuré le 02/12/2026 sur 1 082 matières et 22 jours : le lendemain d'un 4 sur 4, la médiane vendue monte de 17 % (72 % de hausses de plus de 5 %, 13 % de baisses), de 23 % après un signal fort (70 % de hausses, 16 % de baisses), et baisse de 20 % après un saut de 20 % (74 % de baisses), quand un jour quelconque fait 0 % (28 % de hausses, 36 % de baisses). Une tendance mesurée sur 22 jours, pas une certitude : un signal fort sur six baisse quand même."],
    tension_bilan: ["Les alertes d'hier", "Les objets qui étaient en tension la veille de la dernière journée complète (trois conditions au moins, pas déjà en hausse), et ce que leur médiane vendue a fait le lendemain, contre tous les objets notés ce jour-là. C'est la règle jugée en continu, un jour après l'autre : la part des hausses de plus de 5 % doit rester nettement au-dessus de celle des objets quelconques. Un seul jour ne prouve rien ; la suite des jours dit si la règle tient sur ce serveur. Un objet dont la médiane vendue, la veille ou le lendemain, est à plus de 5 fois de sa médiane des 7 jours n'a pas de niveau de prix (une Commission d'artisan passe de quelques cuivres à plusieurs pièces d'argent d'un jour à l'autre) : il reste dans la liste, en fin de classement, avec la mention « prix instable » à la place du pourcentage. Il en va de même dans « Déjà parti »."],
    fourchette: ["Ventes en fourchette", "Pour certains objets et certains jours, les ventes sont estimées par la priorité de prix et rangées en trois degrés de certitude : sûres, probables, possibles. La fourchette va des ventes sûres au total des trois ; la valeur centrale additionne les sûres et les probables. Les unités exclues de cette estimation sont affichées comme sorties sans vente."],
    profondeur: ["Profondeur du marché", "Quantité en vente à chaque niveau de prix, au dernier relevé, du moins cher au plus cher. Votre annonce passe après tout ce qui est moins cher : le trait doré montre où le prix conseillé vous place dans la file."],
    ventesPrix: ["Ventes et annonces par prix", "Les mêmes tranches de prix pour deux choses : les unités vendues sur les 7 derniers jours (ventes sûres, au prix de l'annonce partie) et les unités en vente au dernier relevé. Là où les ventes se concentrent, l'objet trouve preneur ; une tranche pleine d'annonces sans vente est un prix affiché, pas un prix de marché. Le liseré doré marque la tranche du prix conseillé, le liseré gris celle de la médiane vendue des 7 jours."],
    heures: ["Ventes par heure du jour", "Unités vendues par heure du jour, heure de Paris, cumulées sur 7 jours. Poster juste avant les heures pleines réduit le délai de vente."],
    paliers: ["À quel prix ça part", "Ce que deviennent les annonces selon le prix auquel elles ont été posées : vendues, dont vendues dans l'heure, perdues (sorties sans vente) ou encore en vente."],
    recettes: ["Recettes liées", "Les recettes qui fabriquent cet objet et celles qui le consomment, avec la médiane vendue sur 7 jours de ce qu'elles produisent et le nombre vendu par jour. Recettes et sources : SkillUp Forever."],
    bis: ["Rang par spécialisation au niveau 60", "Le rang de l'objet dans les listes d'équipement de niveau 60, avant raid, de l'addon Naowh Forever : pour chaque spécialisation et chaque emplacement, ses auteurs classent les objets candidats du meilleur au moins bon. BiS : le n° 1 de sa liste. Le site lit ces listes comme l'addon les montre en jeu à un personnage de la Horde : les récompenses de quête réservées à l'Alliance et celles des quêtes d'une autre classe sortent de la liste avant de numéroter, l'équipement JcJ y reste. Les deux doigts et les deux bijoux sont lus ensemble, au meilleur des deux rangs. « Retenu avant raid » : l'un des un à trois premiers choix que l'addon garde pour l'emplacement. Un objet absent des listes n'est pas classé : c'est le cas de l'équipement de montée en niveau. Ces listes sont le travail des auteurs de l'addon, reprises telles quelles, sans recalcul."],
    vueGlobale: ["Métiers de l'artisanat", "Une puce par métier, avec le nombre de ses recettes rentables aujourd'hui ; le survol donne aussi les recettes à perte et les non chiffrables. Rentable : le produit vendu, commission déduite, rapporte plus que ses composants. À perte : il rapporte moins. Non chiffrable : on ne peut pas le dire, parce que le produit n'a jamais été vu à l'hôtel des ventes, qu'il ne s'est pas vendu en 7 jours, ou qu'un composant n'a pas de prix ; la raison est sur la ligne. Un clic sur un métier ne garde que ses recettes, un second clic le retire ; on peut en choisir plusieurs, puis mémoriser ce choix comme « mes métiers » : ils passent alors en tête et s'appliquent d'office. Les comptes suivent les réglages : niveau maximal, prix de revente, camp, remise chez les marchands. Une recette grisée par « Mon camp », hors de portée de votre camp, n'est pas comptée. Les enchantements appliqués, qui ne donnent pas d'objet à vendre, n'y sont pas."],
    etoiles: ["Difficulté d'une recette", "De une à cinq étoiles : ce qu'il en coûte d'obtenir la recette, pas de la fabriquer. Chaque chemin connu vaut sa plus forte exigence, et le chemin le plus simple ouvert à votre camp donne la note (réglage « Mon camp »). Une étoile : la recette s'apprend au formateur, ou c'est une recette de départ, connue avec le métier. Deux : un marchand la vend en pièces et sans condition, ou son plan se trouve à cet hôtel des ventes pour une petite somme. Trois : une quête, de la Faveur de marchand, un marchand à stock limité, une réputation moyenne, ou une somme plus forte. Quatre : une réputation haute, une autre monnaie ou des objets à remettre, un coffre ou un vol à la tire, un butin lié que plusieurs monstres lâchent, ou une grosse somme. Cinq : la réputation la plus haute, un butin lié d'un seul monstre, un butin jamais vu à cet hôtel des ventes, ou une très grosse somme. Les rangs et les sommes du jour se lisent au survol d'une tuile et sur la page Méthode. Le prix d'un plan acheté ici est sa médiane vendue des 7 jours, à défaut son plancher, pour que la note ne saute pas avec une annonce isolée ; la ligne de la recette affiche, elle, le plancher du moment, le prix que vous trouverez en cliquant, et rappelle cette médiane quand l'une vaut au moins une fois et demie l'autre. Non classée : aucune source connue, ou une recette que nos relevés ne donnent ni à un formateur ni à un objet. Chaque tuile compte les recettes rentables sur les recettes chiffrées de son niveau, et additionne la taille du marché de ces rentables. Les recettes grisées par « Mon camp » n'y entrent pas. Limites : les relevés de Wowhead Forever ne donnent pas les taux de butin, un plan dont la fiche n'a pas été lue est tenu pour non lié, et le niveau de métier exigé n'entre pas dans la note."],
    lecture: ["Prix de revente", "Médiane vendue 7 j : le prix auquel le produit s'est réellement vendu sur les 7 derniers jours, la lecture de référence. Plancher du moment : l'annonce la moins chère au dernier relevé, c'est-à-dire le prix à battre si vous postez maintenant ; il peut tenir à une seule annonce bradée. À l'inverse, un plancher très au-dessus des ventes récentes ne dit pas que le produit se vendra à ce prix : la revente retenue est plafonnée à 1,5 fois la médiane vendue des 7 jours, et la ligne porte l'étiquette « plafonné ». L'étiquette « fragile » signale une recette dont le verdict change d'une lecture à l'autre : rentable sur 7 jours et à perte en ce moment, ou l'inverse. Au plancher du moment, une recette dont le produit n'a aucune annonce n'est pas chiffrable."],
    coutRevente: ["Coût et revente", "Coût : ce que coûtent les composants d'une fabrication, achetés au moins cher du dernier relevé (la quantité de la recette, en remontant les annonces), ou chez le marchand s'il vend moins cher. Revente : ce que rapporte le produit vendu à l'hôtel des ventes, à la médiane vendue des 7 derniers jours, commission de l'hôtel déduite. Les deux barres sont à la même échelle : quand la barre de revente dépasse celle du coût, la fabrication rapporte ; quand elle est plus courte, elle passe au rouge et la fabrication coûte plus qu'elle ne rapporte. Le pourcentage sous la marge est la rentabilité : la marge nette rapportée au coût ; le bouton « en % » de l'en-tête « Marge nette » classe les recettes sur ce pourcentage, l'en-tête lui-même sur la marge en pièces. Une forte rentabilité sur un produit qui se vend peu rapporte moins qu'une petite sur un produit très demandé : la colonne « Taille du marché » tient compte des deux."],
    artisanat: ["Rentabilité d'une recette", "Produit compté à la médiane vendue des 7 derniers jours, net de la commission de l'hôtel des ventes. Composants achetés au moins cher du dernier relevé : la quantité de la recette, en remontant les annonces de la moins chère à la plus chère ; ou chez le marchand s'il vend moins cher (à son prix de base, ou à votre prix une fois « Ma remise chez les marchands » réglée). La taille du marché, c'est la marge fois toutes les ventes du produit par jour : ce que la fabrication laisse à l'ensemble des vendeurs, à partager entre eux. Le site ne dit pas ce qu'un vendeur en tire : cela dépend de ce qu'il poste, de son prix et du nombre de vendeurs ; « Se vend-il ? » et la part vendue disent si le produit part. La marge est celle d'une fabrication : quand une fabrication donne plusieurs pièces (munitions, huiles, plats cuisinés), le marché compte les fabrications que ces pièces demandent, et non les pièces. Les recettes étiquetées « recharge » ne se fabriquent qu'une fois par temps de recharge et par personnage (transmutations, Étoffe lunaire) : la taille du marché n'en tient pas compte, l'étiquette donne la cadence. Durées relevées sur Wowhead Forever. Un composant lié quand ramassé ne s'achète pas à l'hôtel des ventes : la recette est chiffrée sans lui, et l'étiquette « hors » dit lequel reste à obtenir soi-même."],
    apprendre: ["Comment apprendre une recette", "Du chemin le plus simple au plus long, et seulement ceux qui existent. « Connue d'office » : la recette vient avec le métier. « Source non relevée » : nos relevés ne lui donnent ni formateur ni objet, et rien ne dit qu'elle vienne avec le métier. « Formateur » : son prix et le niveau de métier exigé quand ils sont connus. Sinon la recette s'apprend avec un objet (plan, patron, formule, schéma, parchemin de recette) : « Hôtel des ventes » dit s'il est en vente ici au dernier relevé et à partir de quel prix ; « Marchand » donne le nom, la zone, le camp servi, en rouge la réputation exigée pour l'acheter, le prix, et le stock quand il est limité ; « Quête » et « Butin » renvoient à Wowhead. « Dans le monde » désigne un objet du décor à cliquer, « Coffre » un coffre : ces sources de complément sont relevées page par page sur Wowhead, et celles que seuls ses commentaires donnent le disent, elles restent à vérifier en jeu. Une ligne grisée est hors de portée de votre camp (réglage « Mon camp » de l'artisanat). Formateurs, marchands, prix et réputations viennent du relevé de Wowhead Forever du 23 novembre 2026 : un prix de marchand peut varier avec la réputation, et un stock limité se renouvelle. Un plan ne se paie pas toujours en pièces : le relevé donne alors la monnaie ou l'objet exigé et sa quantité. Pour la Faveur de marchand, gagnée en remettant des caisses détournées remplies, « soit environ » donne l'équivalent en or au cours des caisses du dernier relevé : la remise la moins chère par point, caisse au plancher plus son lot, pour la Faveur de base de la caisse (le survol dit laquelle) ; un bonus de performance peut la doubler, ce qui diviserait ce coût. Pour un objet exigé qui se vend ici, le plancher du moment : c'est alors un plan achetable en or. Les autres monnaies n'ont pas de cours connu ici.", ""],
    margesFab: ["Coût de fabrication et marge", "Le coût est celui des composants d'une fabrication, achetés au moins cher du dernier relevé : la quantité de la recette, en remontant les annonces de la moins chère à la plus chère (prix moyen de ces unités, arrondi au cuivre supérieur), ou le marchand s'il vend moins cher. Un composant dont le dernier relevé ne porte pas la quantité de la recette est compté à son prix de la journée (premier quartile des annonces, en médiane sur les relevés du jour), et sa ligne le dit. Le prix de la journée est rappelé sous un composant quand il s'écarte d'au moins 10 % du prix retenu. Ce coût vaut pour une fabrication : en fabriquer beaucoup oblige à acheter des annonces plus chères, que montre la profondeur du marché sur la fiche du composant. « Rentable dès » est le prix de vente à partir duquel une fabrication ne perd plus rien, commission de l'hôtel des ventes comprise. Le tableau donne ensuite la marge d'une fabrication selon le prix auquel le produit se vend. À la médiane vendue des 7 jours : la référence du site, celle de l'onglet Fabriquer et de la page de la recette. À la médiane vendue des 24 dernières heures : les ventes estimées des 24 heures qui précèdent la dernière photo, plus proches du marché du moment mais moins nombreuses, avec l'écart de cette médiane à celle des 7 jours. Au plancher du moment : l'annonce la moins chère au dernier relevé. Au prix conseillé : celui de la fiche, s'il trouve preneur. Une médiane vendue, c'est le prix auquel la moitié des unités vendues sont parties, ou moins. Un composant lié quand ramassé (butin, quête ou fabrication que l'on garde) ne s'achète pas à l'hôtel des ventes : le coût et la marge sont calculés sans lui, la ligne « À obtenir » le nomme et dit ce que la marge laisse par objet."],
    remise: ["Remise chez les marchands", "Un marchand vend moins cher à qui a de la réputation auprès de sa faction : 5 % au rang Amical, 10 % Honoré, 15 % Révéré, 20 % Exalté dans le barème de Classic (à vérifier en jeu : le prix que le marchand vous affiche fait foi). Sans réglage, le site compte le prix de base du marchand. Avec votre remise, un composant vendu par un marchand est compté au moins cher de son prix remisé et de l'hôtel des ventes ; le coût, la marge, la taille du marché et l'état de chaque recette sont recalculés dans la page, et l'origine de chaque prix est écrite à côté du composant. Limites : un seul taux pour tous les marchands, alors que la remise dépend de la faction de chacun ; la page de la Faveur de marchand garde les chiffres sans remise. Le réglage reste dans ce navigateur : rien n'est envoyé."],
    camp: ["Camp d'une recette", "Certaines recettes ne s'apprennent qu'avec un plan, un patron, une formule ou un schéma qu'un seul camp peut obtenir : récompense d'une quête de ce camp, ou marchand qui ne sert que lui, sans aucun butin. Leur produit peut très bien se vendre à l'hôtel des ventes de l'autre camp : c'est le piège. L'étiquette « plan Alliance seulement » ou « plan Horde seulement » le signale, sur la recette, sur l'objet fabriqué et sur le plan lui-même, avec la source. Un plan lié quand ramassé est introuvable pour l'autre camp ; un plan non lié s'achète à un joueur, et l'avis dit s'il est en vente à cet hôtel des ventes et à quel prix. « Mon camp » grise dans l'artisanat les recettes hors de portée, les range après les autres dans tous les tris et les laisse hors des comptes des puces de métier et des tuiles de difficulté ; il peut aussi les masquer. Le choix reste dans ce navigateur. « Source inconnue » marque une recette dont Wowhead Forever ne connaît aucune source : ce n'est pas un piège établi. Limites : un marchand à stock limité compte comme accessible, un butin en zone ennemie aussi. Le relevé, fait sur Wowhead Forever, n'est pas encore complet : une recette sans étiquette peut ne pas avoir été relevée. Autre cas, plus rare : le jeu réserve quelques objets à un camp, comme la Bannière de faction, qui existe en deux objets du même nom, un par camp. L'étiquette « Alliance seulement » ou « Horde seulement » le dit à côté du nom de l'objet, « produit Alliance seulement » sur la recette qui le fabrique, et « Mon camp » grise cette recette comme les autres. L'exigence est lue sur la fiche de l'objet, à l'API du jeu."],
    faveur: ["Faveur de marchand", "La Faveur de marchand se gagne en remettant des caisses détournées remplies. Le cours du point est le coût de la remise la moins chère par point au dernier relevé : la caisse au plancher plus son lot le moins cher, divisés par la Faveur de base de la caisse (valeurs de l'addon WaylaidCost, hors bonus de performance, qui peut la doubler : à vérifier en jeu). L'équivalent en or d'un plan est son coût en Faveur multiplié par ce cours : il change à chaque relevé. Marge, ventes et taille du marché sont celles de l'artisanat pour la recette que le plan enseigne. « Plan remboursé en N fabrications » divise le coût du plan en or par la marge d'une fabrication, arrondi au-dessus. « Jamais vu » : le produit n'a jamais été en vente à cet hôtel des ventes depuis le début des relevés, ce qui ne dit pas qu'il ne se vendrait pas. Ces plans sont liés quand ramassés, sauf ceux marqués « non lié », qui s'achètent et se revendent à un joueur : pour eux la ligne dit ce que le plan lui-même vaut ici, et l'étiquette « revente > coût » signale un plan qui se revend plus cher, commission déduite, que son coût en Faveur converti. Marchands, coûts et listes viennent du relevé des pages des marchands sur Wowhead Forever ; les autres monnaies n'ont pas de cours connu ici, sauf un objet exigé qui se vend à cet hôtel des ventes."],
    commissions: ["Commissions d'artisan", "Le coût du point de réputation d'une commission d'artisan est la commission au moins cher en vente au dernier relevé, plus l'objet qu'elle demande, divisés par la réputation rendue (175, 225 ou 300 points selon le palier depuis le correctif du 8 décembre 2026 ; 75, 125 et 200 auparavant). L'objet demandé est compté au moins cher de l'achat à l'hôtel des ventes (le moins cher en vente au dernier relevé, s'il y en a assez) et de la fabrication (le coût d'une fabrication de l'onglet Recettes, aux prix du jour) ; les réglages de la page comptent tout à l'achat, ou ne fabriquent qu'avec vos métiers. Chaque objet à rendre porte ses deux prix, à l'hôtel et fabriqué : un point marque celui que le coût retient, l'autre porte l'écart, ce qu'il coûterait de plus (+) ou de moins (-). Une commission scellée révèle, à l'ouverture, une commission au hasard de son palier : son coût attendu est son prix plus le coût moyen de l'objet demandé par les commissions du palier, tirage supposé uniforme. « Pièces rendues déduites » retire du coût la bourse de pièces d'une commission, et les pièces du reçu de livraison. Réputations et bourses viennent de l'addon WaylaidCost et des notes de correctif de Blizzard du 8 décembre 2026, relevées hors du jeu : à vérifier en jeu. « Par PNJ » et « par zone » : chaque commission ne se rendant qu'une fois, le point de réputation d'un groupe est le coût total de ses commissions chiffrées, divisé par leur réputation ; le trajet n'entre pas dans ce coût, il s'estime à part (« Temps de trajet »). Une commission cochée « rendue » sort des sommes et des comptes (« Commissions rendues »)."],
    trajet: ["Temps de trajet", "Le temps estimé pour aller de l'hôtel des ventes de votre ville de départ (Orgrimmar, Undercity ou Thunder Bluff : réglage « Départ » de la page des commissions, ou « Ma ville de départ » du profil) jusqu'au PNJ qui reçoit la commission, aller simple : la marche jusqu'au maître de vol ou au zeppelin, deux minutes d'attente moyenne par zeppelin, le vol, puis la monture. Le retour se fait à la pierre de foyer et n'est pas compté. « ≈ » marque une estimation, tirée du réseau de transport de Classic et à vérifier en jeu ; le signe tombe quand le trajet a été mesuré en jeu, depuis votre ville et jusqu'au PNJ. La réputation par minute divise la réputation des commissions chiffrées du groupe par ce temps. Par zone, le temps va du PNJ le plus proche au plus lointain, la réputation par minute compte le plus lointain, et le tour de la zone entre ses PNJ n'est pas compté."],
    rendues: ["Commissions rendues", "Depuis le correctif du 8 décembre 2026, une commission d'artisan ne se rend plus qu'une fois. Cochez la case d'une commission une fois rendue : elle sort aussitôt des sommes de la page (le compte de la sélection, la réputation, le coût total, le point de réputation et le temps de trajet d'un PNJ ou d'une zone) sans changer de place, puis passe après les autres au prochain affichage de la page. « Masquées » les retire de la liste ; « tout décocher » vide la liste, en deux clics. La liste reste dans ce navigateur : une seule liste, qui ne connaît ni votre personnage ni ce que le jeu a enregistré, et qu'un autre appareil n'a pas. Les tuiles des commissions scellées n'en tiennent pas compte : on ne sait pas si une commission scellée peut en révéler une déjà rendue."],
    caisses: ["Caisses détournées", "Une caisse détournée remplie rend de la Faveur de marchand : son coût est la caisse au moins cher en vente plus son lot le moins cher, et la caisse la moins chère au point donne le cours du point de Faveur, le même que sur la page des plans en Faveur. Le reçu de livraison échange 15 points de Faveur et une caisse contre 50 points de réputation : c'est le coût du point de réputation par la voie des caisses. « Pièces rendues déduites » retire du coût les pièces d'une caisse et celles du reçu. Lots, Faveur de base et reçu viennent de l'addon WaylaidCost, relevés hors du jeu : à vérifier en jeu."],
    marge: ["Marge nette par jour", "Médiane vendue du produit, nette de la commission, moins le coût des composants achetés au moins cher du dernier relevé (la quantité de la recette, en remontant les annonces), ou au prix du marchand quand il vend le composant moins cher."],
    farm: ["Ce qui vaut la peine d'être farmé", "Ce que vous touchez pour chaque objet récolté, dépecé, pêché ou ramassé, net de la commission de l'hôtel des ventes, sur les 7 derniers jours. Seuls figurent les objets qui se vendent vraiment. La chaîne ne connaît ni les zones ni les taux de butin : le lien Wowhead dit où et combien."],
    anomalies: ["Opérations étranges", "Une annonce qui disparaît avant sa fin est comptée vendue, sauf retrait probable. Certaines annonces sont posées à un prix sans rapport avec le marché, jusqu'au prix le plus haut que l'interface accepte, puis retirées : comptées vendues, elles fausseraient l'or échangé d'une journée. Un garde-fou écarte du compte toute annonce partie à plusieurs dizaines de fois le prix courant de l'objet (le premier quartile des annonces du relevé précédent) alors qu'une annonce moins chère reste en vente ; le seuil exact est donné sur la page Anomalies. Mesuré sur 7 jours : au-delà de ce seuil, 9 annonces sur 10 sont des retraits confirmés par une annonce identique moins chère restée en vente. La page liste ces annonces, les ventes comptées qui sortent de l'ordinaire, et les journées où elles pèsent."],
    fraicheur: ["Fraîcheur des données", "La pastille de l'en-tête donne la date de la dernière photo de l'hôtel des ventes intégrée et son âge. Au-delà de 2 heures, elle passe à l'orange : la collecte est en retard."],
  };
  const FARM_BASE = AIDES.farm[1];
  const aide = (cle, label) => `<button type="button" class="aide" data-aide="${cle}" aria-expanded="false" aria-label="${esc(label || "Comment c'est calculé : " + (AIDES[cle] || [""])[0])}">?</button>`;

  // ------------------------------------------------------- stockage du navigateur
  /* Favoris (hv-epingles, la clé garde son nom d'origine), métiers (hv-metiers) et dix dernières recherches
     (hv-recherches) : rien ne sort du navigateur. */
  const boite = {
    lire(cle) { try { const v = JSON.parse(localStorage.getItem(cle)); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
    ecrire(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
  };
  let epingles = boite.lire("hv-epingles").map(Number).filter(Number.isFinite);
  /* Mémoire de la recherche (hv-recherches, 05/12/2026, demande d'Emmanuel) : les dix dernières, la plus récente
     d'abord. Un nombre est un objet ouvert depuis la recherche, un texte une recherche validée par Entrée. */
  const MEM_MAX = 10, FAV_SUG = 8;
  let recherches = boite.lire("hv-recherches").filter((x) => (typeof x === "number" && Number.isFinite(x)) || (typeof x === "string" && x.trim().length >= 2 && x.length <= 60)).slice(0, MEM_MAX);
  function noterRecherche(x) {
    const cle = (v) => typeof v === "string" ? "q:" + norm(v.trim()) : "o:" + v;
    recherches = [x, ...recherches.filter((v) => cle(v) !== cle(x))].slice(0, MEM_MAX);
    boite.ecrire("hv-recherches", recherches);
  }
  let mesMetiers = boite.lire("hv-metiers").map(String);
  /* Camp du lecteur (hv-camp) : « horde » par défaut, c'est l'hôtel des ventes de la Horde ; « alliance » ; « tous » pour ne
     rien griser. Second élément : 1 pour masquer, dans l'artisanat, les recettes dont le plan est réservé à l'autre camp. */
  const campLu = boite.lire("hv-camp");
  let monCamp = ["horde", "alliance", "tous"].includes(campLu[0]) ? campLu[0] : "horde", masquerAutreCamp = campLu[1] === 1;
  const noterCamp = () => boite.ecrire("hv-camp", [monCamp, masquerAutreCamp ? 1 : 0]);
  /* Remise chez les marchands (hv-remise), en pour cent du prix de base : 0 tant que le lecteur n'a rien réglé. */
  const REMISES = [0, 5, 10, 15, 20];
  const remiseLue = Number(boite.lire("hv-remise")[0]);
  let maRemise = REMISES.includes(remiseLue) ? remiseLue : 0;
  /* Ville de départ du lecteur (hv-ville, 06/12/2026) : l'hôtel des ventes d'où il part rendre ses commissions, Orgrimmar
     tant qu'il n'a rien réglé. Les temps de trajet de la page des commissions en dépendent. */
  const VILLES = [["orgrimmar", "Orgrimmar"], ["undercity", "Undercity"], ["thunder_bluff", "Thunder Bluff"]];
  const villeLue = boite.lire("hv-ville")[0];
  let maVille = VILLES.some(([k]) => k === villeLue) ? villeLue : "orgrimmar";
  /* Commissions rendues (hv-rendues, 09/12/2026) : depuis le correctif Blizzard du 08/12/2026, une commission ne se
     rend plus qu'une fois. Le lecteur coche sur la page des commissions celles qu'il a rendues : la liste de leurs
     identifiants, une seule par navigateur (choix d'Emmanuel du 09/12/2026 : pas une par personnage). */
  const comRendues = new Set(boite.lire("hv-rendues").map(Number).filter(Number.isFinite));
  const noterRendues = () => boite.ecrire("hv-rendues", [...comRendues]);
  /* Niveaux de métier du lecteur (hv-niveaux, 05/12/2026) : paires [métier, niveau de 1 à 300], pour ne proposer sur
     l'accueil que ce qu'il sait fabriquer ou ramasser. Un métier sans niveau n'est pas filtré. */
  const NIV_MAX = 300;
  const mesNiveaux = new Map(boite.lire("hv-niveaux").filter((x) => Array.isArray(x) && Number.isFinite(Number(x[1])) && x[1] >= 1 && x[1] <= NIV_MAX).map((x) => [String(x[0]), Math.round(Number(x[1]))]));
  const noterNiveaux = () => boite.ecrire("hv-niveaux", [...mesNiveaux]);
  const niveauDe = (m) => mesNiveaux.has(String(m)) ? mesNiveaux.get(String(m)) : null;
  const noterMetiers = () => boite.ecrire("hv-metiers", mesMetiers);
  /* « Vaut le coup » : une recette rentable dont une fabrication laisse au moins 10 % de son coût, et dont le marché
     (la marge fois toutes les ventes du jour) pèse au moins 5 po par jour. Seuils d'exemple, validés comme tels le
     05/12/2026 ; le second porte sur le marché depuis le 06/12/2026, à ajuster à l'usage.
     Taille du marché (06/12/2026, remarque d'Emmanuel : le « gain par jour d'un vendeur » partait du principe qu'un même
     vendeur fait à lui seul toute la demande ; sa décision, « Marché seul ») : le site n'attribue plus de part de marché
     à un vendeur. Il montre le marché, marge fois toutes les ventes, à partager entre tous les vendeurs, et dit à côté
     si le produit se vend. Les colonnes gain_j et ecoulable_j restent dans l'export, les pages ne les lisent plus. */
  const COUP = { marge: 0.10, marche: 50000 };
  /* Ce qui se ramasse : la valeur nette de l'unité fois les unités vendues par jour. */
  const marcheFarm = (r) => Math.round((r.valeur_nette ?? Math.round((r.med_vendu_7j || 0) * 0.95)) * (r.vendus_j || 0));
  /* Métiers de ramassage : ceux dont data/farm.json porte des objets (récolte et pêche). */
  /* Méthode et filtres repliés (05/12/2026) : le contenu passe avant la méthode. Un bloc replié garde son état tant
     que le lecteur reste sur la page (un filtre redessine la vue) ; il se referme quand il en change. */
  const plis = new Map();
  const pli = (id, resume, corps, ouvert) => `<details class="pli" data-pli="${id}"${(plis.has(id) ? plis.get(id) : !!ouvert) ? " open" : ""}><summary>${resume}</summary><div class="pli-c">${corps}</div></details>`;
  /* Un bloc « Comment apprendre » replié, son titre sert de poignée (fiche à deux niveaux, 05/12/2026). Un bloc qui n'a
     pas la forme attendue reste tel quel. */
  const plierAppr = (id, html, ouvert) => {
    const m = html ? /^<section class="appr" aria-label="([^"]*)"><h2>([\s\S]*?)<\/h2>([\s\S]*)<\/section>$/.exec(html) : null;
    return m ? `<details class="appr pli-a" data-pli="${id}"${(plis.has(id) ? plis.get(id) : !!ouvert) ? " open" : ""} aria-label="${m[1]}"><summary><h2>${m[2]}</h2></summary>${m[3]}</details>` : (html || "");
  };
  /* Un graphique dessiné dans un bloc replié n'a pas de largeur : il se redessine quand son bloc s'ouvre. */
  document.addEventListener("toggle", (e) => { const d = e.target; if (!d || !d.dataset || !d.dataset.pli) return; plis.set(d.dataset.pli, d.open); if (d.open && d.querySelector(".graphique")) D.graphiques.forEach((f) => f()); }, true);
  const RAMASSE = ["186", "182", "393", "356"], RAMASSE_LE ={ 186: "le minage", 182: "l'herboristerie", 393: "le dépeçage", 356: "la pêche" };
  function basculerEpingle(id) {
    epingles = epingles.includes(id) ? epingles.filter((i) => i !== id) : [...epingles, id];
    boite.ecrire("hv-epingles", epingles);
    if (D.rafraichir) D.rafraichir();
    majEpingles();
  }
  function majEpingles() {
    $$(".epingle[data-id]").forEach((b) => {
      const on = epingles.includes(Number(b.dataset.id));
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.title = on ? "Retirer des favoris" : "Ajouter aux favoris";
      const t = b.querySelector(".txt"); if (t) t.textContent = on ? "Favori" : "Ajouter aux favoris";
    });
  }
  const boutonEpingle = (o, grand) => `<button type="button" class="epingle${grand ? " grand" : ""}" data-id="${o.id}" aria-pressed="false" aria-label="${esc(o.nom)} en favori">${ETOILE}${grand ? '<span class="txt">Ajouter aux favoris</span>' : ""}</button>`;

  // ------------------------------------------------------------------ données
  async function charger(url) {
    if (!D.cache.has(url)) {
      D.cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} : ${r.status}`); return r.json(); })
        .catch((e) => { D.cache.delete(url); throw e; }));
    }
    return D.cache.get(url);
  }
  const chargerFacultatif = (url) => charger(url).catch(() => null);
  /* Chaque fichier porte ses colonnes : les lignes sont lues par nom de colonne, pas par position. */
  const tab = (colonnes, lignes) => { const n = (colonnes || []).length; return (lignes || []).map((l) => { const r = {}; for (let i = 0; i < n; i++) r[colonnes[i]] = l[i]; return r; }); };
  /* Remise chez les marchands (26/11/2026, remarque de Saby : son charbon lui coûte 4 pa 50 chez le marchand, le site le
     comptait 4 pa 84 à l'hôtel des ventes faute de connaître sa remise de réputation). data/artisanat.json porte, pour
     chaque composant vendu par un marchand, [prix de base, prix à l'hôtel ou null] (clé marchands). lignesRemise refait
     pour un taux le calcul d'exporter_site.py, mêmes formules et mêmes arrondis : composant au moins cher du prix remisé
     (arrondi au cuivre inférieur) et de l'hôtel, puis coût, marge, gain d'un vendeur, taille du marché, état, marge au
     plancher du moment et étiquette « fragile ». Une ligne que la remise ne touche pas est rendue telle quelle ; `tout`
     les recalcule toutes (contrôle de fidélité à l'export, au taux 0). */
  function lignesRemise(art, taux, tout) {
    const C = {}; (art.colonnes || []).forEach((c, i) => { C[c] = i; });
    const M = art.marchands || {}, com = art.commission || 0, plafond = art.plafond_jour ?? 20, part = art.part_marche ?? 0.1;
    const ent = (x) => Math.trunc(x) + 0;
    return (art.lignes || []).map((l) => {
      let touche = !!tout, complet = true, cout = 0;
      const comps = (l[C.composants] || []).map((c) => {
        if (estLie(c)) return c;
        if (c[2] == null) { complet = false; return c; }
        const m = M[c[0]];
        let x = c;
        if (m) {
          /* Le prix à l'hôtel de ce composant pour cette recette : celui de sa ligne depuis le 09/12/2026 (prix du dernier
             relevé pour la quantité de la recette, ou prix de la journée à défaut) ; un fichier plus ancien n'a que le prix
             de la journée, le même pour toutes les recettes, dans marchands. */
          const hvp = c.length > 4 ? (c[4] ?? c[5] ?? null) : m[1];
          const rem = Math.floor(m[0] * (100 - taux) / 100), hv = hvp != null && hvp < rem;
          const pu = hv ? hvp : rem, src = hv ? "HV" : "marchand";
          if (pu !== c[2] || src !== c[3]) { x = c.slice(); x[2] = pu; x[3] = src; touche = true; }
        }
        cout += x[2] * x[1];
        return x;
      });
      if (!touche) return l;
      const n = l.slice();
      n[C.composants] = comps;
      if (!complet) return n;
      n[C.cout] = ent(cout);
      if (l[C.etat] === "non_chiffrable") return n;
      const qp = l[C.qp] || 1, vj = l[C.vendus_j] || 0, rh = l[C.recharge_h], revI = l[C.revente_instant];
      const margeF = l[C.med_vendu_7j] * qp * (1 - com) - cout, marge = ent(margeF);
      let ecoul = Math.min(vj, Math.max(plafond, part * vj));
      if (rh != null) ecoul = rh ? Math.min(ecoul, 24 / rh * qp) : 0;
      const margeI = revI ? ent(revI * qp * (1 - com) - cout) : null;
      n[C.marge] = marge; n[C.gain_j] = ent(margeF * ecoul / qp); n[C.marche_j] = ent(margeF * vj / qp);
      n[C.etat] = marge > 0 ? "rentable" : "perte";
      n[C.marge_instant] = margeI; n[C.fragile] = margeI != null && (marge > 0) !== (margeI > 0);
      return n;
    });
  }
  /* Le document de l'artisanat au taux du lecteur : l'original tant que la remise est à 0, sinon une copie dont les
     lignes sont recalculées (gardée par document et par taux), marquée de sa remise. */
  const artRemise = new WeakMap();
  function avecRemise(art) {
    if (!art || !maRemise || !art.marchands || !Array.isArray(art.lignes)) return art;
    let parTaux = artRemise.get(art);
    if (!parTaux) { parTaux = new Map(); artRemise.set(art, parTaux); }
    if (!parTaux.has(maRemise)) parTaux.set(maRemise, { ...art, lignes: lignesRemise(art, maRemise), remise: maRemise });
    return parTaux.get(maRemise);
  }
  /* D'où vient le prix d'un composant, et ce que vaut l'autre source quand un marchand le vend aussi. */
  const prixRemise = (art, id) => { const m = (art.marchands || {})[id]; return m ? Math.floor(m[0] * (100 - (art.remise || 0)) / 100) : null; };
  const aMarchand = (art, comps) => (comps || []).some((x) => (art.marchands || {})[x[0]]);
  /* Composants au dernier relevé (09/12/2026, remarque d'Emmanuel sur la Feuillerêve du Flacon de pouvoir suprême : comptée
     57 pa 99, le premier quartile des annonces en médiane sur la journée, quand la profondeur du marché de sa fiche la
     montrait à 50 pa au dernier relevé). Une ligne de composant de data/artisanat.json est depuis [objet, quantité, prix
     retenu, source, prix du relevé, prix de la journée] : le prix du relevé est celui de l'achat de la quantité de la
     recette au moins cher du dernier relevé, vide quand le relevé ne porte pas cette quantité ; le composant est alors
     compté à son prix de la journée (repliJour) et la ligne le dit. Le prix de la journée est rappelé quand il s'écarte
     d'au moins ECART_JOUR du prix retenu (rappelJour). Un fichier d'avant le lot a des lignes de quatre cases : ni rappel
     ni repli, et la page écrit « au prix du jour » (quandCout). */
  const ECART_JOUR = 0.10;
  const repliJour = (c) => !!c && c.length > 5 && c[3] !== "marchand" && c[2] != null && c[4] == null;
  const rappelJour = (c) => c && c.length > 5 && c[3] !== "marchand" && c[4] != null && c[5] != null && c[2] > 0 && Math.abs(c[5] / c[2] - 1) >= ECART_JOUR ? `${prixTexte(c[5])} sur la journée` : "";
  /* Ce que la ligne d'un composant dit du prix de la journée, à la suite de sa source : en texte, ou en gris entre parenthèses. */
  const jourComp = (c, gris) => { const t = repliJour(c) ? `prix de la journée, faute de ${fmtN(c[1], 2)} en vente au dernier relevé` : rappelJour(c);
    return !t ? "" : gris ? ` <span class="nd">(${t})</span>` : repliJour(c) ? `, ${t}` : ` · ${t}`; };
  /* À quel moment sont pris les prix des composants : au dernier relevé (cout_au « releve » et photo_paris de
     data/artisanat.json), au prix du jour dans un fichier d'avant le lot ou exporté sans les annonces du relevé. */
  const quandCout = (art) => {
    if (!art || art.cout_au !== "releve") return `au prix du ${esc(dateFr(art && art.jour, true))}`;
    const pp = String(art.photo_paris || "");
    return pp.length >= 16 ? `au relevé du ${esc(pp.slice(0, 5))} à ${esc(pp.slice(11, 13))}${NBSP}h${NBSP}${esc(pp.slice(14, 16))}` : "au dernier relevé";
  };
  /* Composants liés quand ramassés (29/12/2026, remarque d'Emmanuel devant la Cape changeante, que la fiche disait « non
     chiffrable : pas de prix pour objet 12753 » : « peut-être calculer quand même le prix de fabrication, les items en
     question sont liés quand ramassés, ils n'ont pas de prix mais doivent être dropés par le crafteur »). Un objet lié
     quand ramassé ne passe jamais par l'hôtel des ventes : sa ligne de composant de data/artisanat.json porte la source
     « lie » et un prix vide, et le coût, la marge et l'état de la recette sont ceux de ses autres composants. La page
     le dit partout où elle montre ce coût : étiquette « hors 4 × Peau des ombres » (etqLies), mention en clair
     (mentionLies) et ce que la marge laisse par objet lié (parLie). sansPrixDe : les composants sans prix pour une
     autre raison, qui eux empêchent toujours de chiffrer. nomHors : le nom d'un composant que l'index n'a pas, faute
     de l'avoir jamais vu en vente, lu par l'export à l'API du jeu (clé noms_composants). Un fichier d'avant le lot
     n'a ni source « lie » ni noms : rien ne change alors. */
  const estLie = (c) => !!c && c[3] === "lie";
  const liesDe = (comps) => (comps || []).filter(estLie);
  const sansPrixDe = (comps) => (comps || []).filter((c) => c[2] == null && !estLie(c));
  const nomHors = (art, i) => { const n = art && art.noms_composants ? art.noms_composants[i] : null; return n ? String(n) : "objet " + i; };
  const nomComp = (art, i) => { const o = D.parId.get(i); return o ? o.nom : nomHors(art, i); };
  const listeLies = (art, comps) => liesDe(comps).map((c) => `${fmtN(c[1], 2)}${NBSP}× ${nomComp(art, c[0])}`).join(", ");
  const TITRE_LIE = "Lié quand ramassé : cet objet ne s'achète pas à l'hôtel des ventes, il faut l'obtenir soi-même (butin, quête ou fabrication). Le coût et la marge de la recette ne le comptent pas.";
  const etqLies = (art, comps) => liesDe(comps).length ? `<span class="etq-f" title="${TITRE_LIE}">hors ${esc(listeLies(art, comps))}</span>` : "";
  /* Ce que la marge laisse par objet lié, quand la recette n'en demande qu'une sorte et qu'elle gagne : de quoi juger
     si l'objet vaut d'être obtenu pour elle. */
  const parLie = (a) => { const l = liesDe(a && a.composants); return l.length === 1 && l[0][1] > 0 && a.etat !== "non_chiffrable" && nb(a.marge) && a.marge > 0 ? Math.round(a.marge / l[0][1]) : null; };
  function mentionLies(art, a) {
    const l = liesDe(a.composants), p = parLie(a);
    return `<b>${esc(listeLies(art, a.composants))}</b> <span class="nd">· « lié quand ramassé » : ne s'achète pas à l'hôtel des ventes, à obtenir soi-même ; ni le coût ni la marge ne le comptent</span>`
      + (p != null ? ` <span class="nd">·</span> soit <b>${prixTexte(p)}</b> de marge par ${esc(nomComp(art, l[0][0]))}` : "");
  }
  function origineComp(art, id, pu, src, c) {
    if (pu == null) return src === "lie" ? "lié quand ramassé : ne s'achète pas, à obtenir soi-même" : "pas de prix";
    const m = (art.marchands || {})[id];
    if (src === "marchand") return `${prixTexte(pu)} au marchand${m && art.remise ? `, remise de ${art.remise}${NBSP}% sur ${prixTexte(m[0])}` : ""}`;
    return `${prixTexte(pu)} à l'hôtel des ventes${jourComp(c)}${m ? ` ; ${prixTexte(prixRemise(art, id))} au marchand${art.remise ? `, remise de ${art.remise}${NBSP}% comprise` : ", sans remise"}` : ""}`;
  }
  function sourceComp(art, id, src, c) {
    const m = (art.marchands || {})[id];
    if (src === "marchand") return `marchand${m && art.remise ? ` <span class="nd">(remise de ${art.remise}${NBSP}% sur ${prixTexte(m[0])})</span>` : ""}`;
    return `hôtel des ventes${jourComp(c, true)}${m ? ` <span class="nd">(marchand : ${prixTexte(prixRemise(art, id))}${art.remise ? `, remise de ${art.remise}${NBSP}% comprise` : ", sans remise"})</span>` : ""}`;
  }
  const choixRemise = () => `<span class="puces serre remise" role="group" aria-label="Votre remise chez les marchands">${REMISES.map((k) => `<button type="button" class="puce" data-remise="${k}" aria-pressed="${k === maRemise}">${k}${NBSP}%</button>`).join("")}</span>`;
  function objetDe(r) {
    return { id: r.id, nom: r.nom || r.nom_en || `Objet ${r.id}`, en: r.nom_en && r.nom_en !== r.nom ? r.nom_en : "", classe: r.classe || "", sc: r.sous_classe || "", qual: r.qualite || null,
      niv: r.niveau ?? null, emp: r.empilable, src: r.sources || [], vj: r.vendus_j ?? 0, valj: r.valeur_j ?? 0, mv7: r.med_vendu_7j ?? null, mv1: r.med_vendu_dernier ?? null,
      pl: r.plancher ?? null, st: r.stock ?? null, tend: r.tendance ?? null, vtot: r.vendus_total ?? 0, valtot: r.valeur_total ?? 0, premier: r.premier_jour, dernier: r.dernier_jour,
      dep: r.deposes_j ?? null, taux: r.taux ?? null, hs: r.heures_stock ?? null, tn: r.tension ?? null, tforte: !!r.tension_forte, tdeja: !!r.tension_deja,
      k: norm(r.nom) + " | " + norm(r.nom_en) };
  }
  const metierFr = (m) => (D.meta && D.meta.metiers && D.meta.metiers[String(m)] || {}).fr || String(m);
  const classeTexte = (o) => [o.classe, o.sc && o.sc !== o.classe ? o.sc : null].filter(Boolean).join(" · ");
  const soutenu = (o) => o.classe !== "Projectile" && (o.vj || 0) >= SEUIL.vj && (o.valj || 0) >= SEUIL.valj;
  /* Heures de stock utiles : un 0 h affiché alors qu'il reste du stock est un artefact, pas une pénurie. */
  const hsUtile = (o) => (!nb(o.hs) || (o.hs < 0.05 && o.st > 0)) ? null : o.hs;
  function sourcesTexte(src, noeud) {
    const out = [];
    for (const s of src || []) {
      const [t, m] = String(s).split(":");
      if (t === "recolte") out.push((m === "356" ? "pêche" : "récolte : " + metierFr(m)) + (noeud ? ` (niveau ${noeud})` : ""));
      else if (t === "fabrique") out.push("fabriqué : " + metierFr(m));
      else if (t === "butin") out.push("butin de créatures");
      else if (t === "marchand") out.push(m === "limite" ? "marchand, stock limité" : "marchand");
      else if (t === "quete") out.push("objet de quête");
    }
    return out;
  }
  /* Mini-courbes : médiane vendue par jour (data/courbes.json). La variation se lit sur la même fenêtre que la courbe. */
  /* Fenêtre des mini-courbes et de leur variation : les sept derniers jours du fichier (qui en porte quatorze). Sur un serveur
     jeune, quatorze jours remontent aux prix du lancement et donnent des variations de +1 000 % sans intérêt. */
  const FEN_COURBE = 7;
  /* Lot 5 (05/12/2026) : data/courbes.json (590 Ko) ne se charge plus au démarrage. Seules les vues qui dessinent une
     mini-courbe ou trient par variation l'attendent : le routeur le charge avant de les afficher, une fois par visite. */
  const VUES_COURBES = ["marche", "classement", "recherche", "mes-objets"];
  async function avecCourbes() {
    if (D.courbesLues) return;
    const c = await chargerFacultatif("data/courbes.json");
    D.courbes = c && Array.isArray(c.jours) && c.jours.length >= 2 && c.lignes && typeof c.lignes === "object" ? c : null;
    D.courbesLues = true;
  }
  const nCourbe = () => Math.min(FEN_COURBE, D.courbes.jours.length);
  const courbe = (id) => { const l = D.courbes && D.courbes.lignes[id]; return Array.isArray(l) ? l.slice(-FEN_COURBE) : null; };
  const libCourbe = () => `${nCourbe()}${NBSP}j`;
  function var14(id) {
    if (!D.courbes) return null;
    if (!D.v14.has(id)) {
      const v = (courbe(id) || []).filter((x) => nb(x) && x > 0);
      D.v14.set(id, v.length >= 2 ? v[v.length - 1] / v[0] - 1 : null);
    }
    return D.v14.get(id);
  }
  const dernierCours = (id) => { const v = (courbe(id) || []).filter((x) => nb(x)); return v.length ? v[v.length - 1] : null; };
  /* Variation d'un objet : celle de la courbe quand elle existe, sinon la tendance du dernier jour contre les 7 jours. */
  const variationDe = (o) => D.courbes ? var14(o.id) : o.tend;
  function celluleTendance(o) {
    if (!D.courbes) return `<div class="tend">${variation(o.tend, "jour / 7 j", "Dernier jour contre la médiane des 7 jours")}</div>`;
    const l = courbe(o.id), v = var14(o.id);
    if (!l || v == null) return `<div class="tend">${ND}</div>`;
    return `<div class="tend">${mini(l, { label: `Prix médian vendu de ${o.nom} sur ${nCourbe()} jours` })}${variation(v, libCourbe(), `Dernière valeur contre la première sur ${nCourbe()} jours`)}</div>`;
  }
  /* Change des paramètres de l'adresse courante (lue à l'instant, pour garder un filtre saisi entre-temps). */
  function majHash(changements) {
    const [chemin, qs] = location.hash.slice(1).split("?"), p = new URLSearchParams(qs || "");
    for (const [k, v] of Object.entries(changements)) { if (v === "" || v == null) p.delete(k); else p.set(k, v); }
    location.hash = (chemin || "/accueil") + (p.toString() ? "?" + p.toString() : "");
  }
  /* Met le filtre saisi dans l'adresse sans relancer la vue (l'adresse reste partageable). */
  function noterParam(nom, valeur) {
    const [chemin, qs] = location.hash.slice(1).split("?"), p = new URLSearchParams(qs || "");
    if (valeur) p.set(nom, valeur); else p.delete(nom);
    try { history.replaceState(null, "", "#" + chemin + (p.toString() ? "?" + p.toString() : "")); } catch (e) { /* adresse inchangée */ }
  }
  const titre = (t) => { document.title = (t ? t + " · " : "") + "Hôtel des ventes Forever"; };

  // ------------------------------------------------------------------ graphiques
  function echelle(min, max, n = 4) {
    if (!(max > min)) max = min + (Math.abs(min) || 1);
    const brut = (max - min) / n, p = Math.pow(10, Math.floor(Math.log10(brut))), r = brut / p;
    const pas = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
    const lo = Math.floor(min / pas) * pas, hi = Math.ceil(max / pas) * pas, ticks = [];
    for (let v = lo; v <= hi + pas / 2; v += pas) ticks.push(Number(v.toFixed(6)));
    return { min: lo, max: hi, ticks };
  }
  /* Graduations : en entier sous 10 000, compactes au-delà (k, M), un seul style par axe. */
  function fmtAxe(t, e) {
    if (t === 0) return "0";
    const a = Math.max(Math.abs(e.max), Math.abs(e.min));
    if (a >= 1e6) return fmtN(t / 1e6, 2) + NBSP + "M";
    if (a >= 1e4) return fmtN(t / 1e3, 1) + NBSP + "k";
    return fmtN(t, 2);
  }
  const unitePrix = (a) => a >= 10000 ? { div: 10000, nom: "en pièces d'or" } : a >= 100 ? { div: 100, nom: "en pièces d'argent" } : { div: 1, nom: "en pièces de cuivre" };
  const f1 = (v) => v.toFixed(1);
  /* Barre : extrémité de donnée arrondie (4 px), base carrée. */
  function chemBarre(x, w, yt, y0, r = 4) {
    r = Math.max(0, Math.min(r, (y0 - yt) / 2, w / 2));
    return `M${f1(x)},${f1(y0)}V${f1(yt + r)}Q${f1(x)},${f1(yt)} ${f1(x + r)},${f1(yt)}H${f1(x + w - r)}Q${f1(x + w)},${f1(yt)} ${f1(x + w)},${f1(yt + r)}V${f1(y0)}Z`;
  }
  /* Indices à étiqueter sur l'axe du temps, en partant de la fin pour que le dernier jour soit toujours nommé. */
  const etiquettesFin = (n, slot, minPx) => { const pas = Math.max(1, Math.ceil(minPx / slot)); return (i) => (n - 1 - i) % pas === 0; };
  function infobulle(cont) { let t = cont.querySelector(".infobulle"); if (!t) { t = document.createElement("div"); t.className = "infobulle"; t.hidden = true; cont.appendChild(t); } return t; }
  function placer(t, px, W) { const l = t.offsetWidth || 190; t.style.left = Math.max(0, Math.min(W - l, px + 14 + l > W ? px - l - 14 : px + 14)) + "px"; t.style.top = "6px"; }
  /* Ligne d'infobulle : nom de la série (avec sa clé de couleur) puis valeur, déjà en HTML sûr. */
  const rangee = (couleur, nom, valeurHtml) => `<div class="r"><span>${couleur ? `<span class="cle" style="border-color:${couleur}"></span>` : ""}${esc(nom)}</span><b>${valeurHtml}</b></div>`;
  /* Branche pointeur et clavier sur un svg : survol, flèches gauche et droite, Échap. */
  function brancher(el, n, indexDe, montrer, cacher) {
    let actif = -1;
    const va = (i) => { if (i !== actif) { actif = i; montrer(i); } };
    const stop = () => { actif = -1; cacher(); };
    el.addEventListener("pointermove", (ev) => { const i = indexDe(ev); if (i != null) va(i); });
    el.addEventListener("pointerdown", (ev) => { const i = indexDe(ev); if (i != null) va(i); });
    el.addEventListener("pointerleave", stop);
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { ev.preventDefault(); va(Math.max(0, Math.min(n - 1, (actif < 0 ? n - 1 : actif) + (ev.key === "ArrowRight" ? 1 : -1)))); }
      else if (ev.key === "Escape") stop();
    });
    el.addEventListener("focus", () => { if (actif < 0 && el.matches(":focus-visible")) va(n - 1); });
    el.addEventListener("blur", stop);
  }
  /* Deux panneaux sur un seul axe de temps : des lignes de prix en haut, des barres de volume dessous.
     cfg = { jours, titre, haut: { titre, lignes: [{ couleur, valeurs }] }, stock: { titre, lignes: [{ couleur, valeurs, fin }] } (facultatif, panneau du milieu, en unités),
             bas: { titre, barres: [{ couleur, valeurs }] },
             bande(i) -> jour incomplet, moustache(i) -> [bas, haut] ou null, bulle(i) -> html, vide } */
  function graphiquePanneaux(cont, cfg) {
    const dessiner = () => {
      const W = Math.max(260, Math.floor(cont.clientWidth) || 720), etroit = W < 520, n = cfg.jours.length;
      const vh = cfg.haut.lignes.flatMap((s) => s.valeurs).filter((v) => v != null);
      const st = cfg.stock && cfg.stock.lignes ? cfg.stock : null, vs = st ? st.lignes.flatMap((s) => s.valeurs).filter((v) => v != null) : [];
      const mous = cfg.jours.map((_, i) => cfg.moustache ? cfg.moustache(i) : null);
      const maxB = Math.max(0, ...cfg.bas.barres.flatMap((s) => s.valeurs.map((v) => v || 0)), ...mous.filter(Boolean).map((m) => m[1]));
      if (!n || (!vh.length && !(maxB > 0))) { cont.innerHTML = `<p class="rien">${esc(cfg.vide || "Aucune donnée sur cette fenêtre.")}</p>`; return; }
      /* Axe des prix borné (cfg.haut.borner, 05/12/2026) : une pointe isolée, plus de deux fois au-dessus du neuvième
         décile, écrasait toute la courbe (Barre de thorium : un plancher à 4,5 po le premier jour pour des prix de 20 pa).
         L'axe s'arrête à la plus haute valeur ordinaire ; les trois derniers jours ne sont jamais coupés, une hausse
         récente reste lisible. Une pointe coupée est tracée en haut du panneau par un triangle, la bulle donne sa valeur. */
      let plaf = null;
      if (cfg.haut.borner && vh.length >= 8) {
        const tri = [...vh].sort((a, b) => a - b), p90 = tri[Math.floor((tri.length - 1) * .9)];
        const fin = cfg.haut.lignes.flatMap((l) => l.valeurs.slice(-3)).filter((v) => v != null);
        const ordinaire = Math.max(...tri.filter((v) => v <= 2 * p90), ...fin);
        if (p90 > 0 && tri[tri.length - 1] > ordinaire) plaf = ordinaire;
      }
      const vhb = plaf == null ? vh : vh.map((v) => Math.min(v, plaf));
      const u = unitePrix(vhb.length ? Math.max(...vhb.map(Math.abs)) : 0), pv = vhb.map((v) => v / u.div);
      const ep = echelle(pv.length ? Math.min(...pv) : 0, pv.length ? Math.max(...pv) : 1, 4), eb = echelle(0, maxB, 3), es = st ? echelle(0, vs.length ? Math.max(...vs) : 1, 3) : null;
      const libs = ep.ticks.map((t) => fmtAxe(t, ep)).concat(eb.ticks.map((t) => fmtAxe(t, eb))).concat(es ? es.ticks.map((t) => fmtAxe(t, es)) : []);
      const mg = Math.max(etroit ? 30 : 38, Math.ceil(Math.max(...libs.map((s) => s.length)) * 6.3) + 11), md = etroit ? 6 : 12;
      const hp = etroit ? 176 : 232, hv = etroit ? 96 : 124, hs = st ? (etroit ? 84 : 110) : 0, t1 = 22, entre = 38, bas = 24;
      const H = t1 + hp + entre + (st ? hs + entre : 0) + hv + bas, slot = (W - mg - md) / n, xc = (i) => mg + (i + .5) * slot;
      const yp = (c) => t1 + (ep.max - (plaf != null && c > plaf ? ep.max : c / u.div)) * hp / ((ep.max - ep.min) || 1);
      const ts = t1 + hp + entre, ys0 = ts + hs, ys = (v) => ys0 - v * hs / ((es && es.max) || 1);
      const tv = ts + (st ? hs + entre : 0), y0 = tv + hv, yv = (v) => y0 - v * hv / (eb.max || 1);
      let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" tabindex="0" aria-label="${esc(cfg.titre)} Flèches gauche et droite pour lire jour par jour, Échap pour quitter.">`;
      for (let i = 0; i < n; i++) if (cfg.bande && cfg.bande(i)) s += `<rect class="bande" x="${f1(mg + i * slot)}" y="${t1}" width="${f1(slot)}" height="${y0 - t1}"/>`;
      s += `<text class="titre-panneau" x="0" y="11">${esc(cfg.haut.titre)}, ${u.nom}${plaf != null ? ", pointes coupées ▲" : ""}</text>${st ? `<text class="titre-panneau" x="0" y="${ts - 11}">${esc(st.titre)}</text>` : ""}<text class="titre-panneau" x="0" y="${tv - 11}">${esc(cfg.bas.titre)}</text>`;
      for (const t of ep.ticks) s += `<line class="${t === 0 && ep.min < 0 ? "axe" : "grille"}" x1="${mg}" x2="${W - md}" y1="${f1(yp(t * u.div))}" y2="${f1(yp(t * u.div))}"/><text class="tick" x="${mg - 7}" y="${f1(yp(t * u.div) + 4)}" text-anchor="end">${fmtAxe(t, ep)}</text>`;
      for (const t of eb.ticks) s += `<line class="${t ? "grille" : "axe"}" x1="${mg}" x2="${W - md}" y1="${f1(yv(t))}" y2="${f1(yv(t))}"/><text class="tick" x="${mg - 7}" y="${f1(yv(t) + 4)}" text-anchor="end">${fmtAxe(t, eb)}</text>`;
      if (st) for (const t of es.ticks) s += `<line class="${t ? "grille" : "axe"}" x1="${mg}" x2="${W - md}" y1="${f1(ys(t))}" y2="${f1(ys(t))}"/><text class="tick" x="${mg - 7}" y="${f1(ys(t) + 4)}" text-anchor="end">${fmtAxe(t, es)}</text>`;
      const nomme = etiquettesFin(n, slot, 44);
      for (let i = 0; i < n; i++) if (nomme(i)) s += `<text class="tick" x="${f1(xc(i))}" y="${H - 6}" text-anchor="middle">${dateCourt(cfg.jours[i])}</text>`;
      /* volumes : la première série en barre large, les suivantes posées dessus, plus étroites */
      const wd = Math.max(2, Math.min(24, slot * .62));
      cfg.bas.barres.forEach((b, k) => {
        const w = k ? Math.max(1.5, Math.round(wd * .5)) : wd;
        b.valeurs.forEach((v, i) => { if (v > 0) s += `<path data-i="${i}" d="${chemBarre(xc(i) - w / 2, w, yv(v), y0, k ? 3 : 4)}" fill="${b.couleur}"/>`; });
      });
      mous.forEach((m, i) => { if (m && m[1] > m[0]) s += `<line class="moustache" x1="${f1(xc(i))}" x2="${f1(xc(i))}" y1="${f1(yv(m[0]))}" y2="${f1(yv(m[1]))}"/>`; });
      /* prix : lignes de 2 px, marqueurs cerclés de la couleur du fond */
      const rm = n > 45 ? 0 : etroit || n > 21 ? 3.5 : 4;
      const tracer = (lignes, y, coupe) => { for (const l of lignes) {
        let d = "", ouvert = false;
        l.valeurs.forEach((v, i) => { if (v == null) { ouvert = false; return; } d += (ouvert ? " L" : " M") + f1(xc(i)) + "," + f1(y(v)); ouvert = true; });
        if (d) s += `<path class="ligne-serie${l.fin ? " fine" : ""}" d="${d.trim()}" stroke="${l.couleur}"/>`;
        l.valeurs.forEach((v, i) => {
          const seul = v != null && l.valeurs[i - 1] == null && l.valeurs[i + 1] == null;
          if (v != null && coupe && coupe(v)) { s += `<path class="marqueur" d="M${f1(xc(i) - 5)},${f1(y(v) + 4)} L${f1(xc(i))},${f1(y(v) - 5)} L${f1(xc(i) + 5)},${f1(y(v) + 4)} Z" fill="${l.couleur}"/>`; return; }
          if (v != null && (rm || seul)) s += `<circle class="marqueur" cx="${f1(xc(i))}" cy="${f1(y(v))}" r="${l.fin ? Math.max(2, (rm || 3) - 1) : (rm || 3)}" fill="${l.couleur}"/>`;
        });
      } };
      tracer(cfg.haut.lignes, yp, plaf != null ? (v) => v > plaf : null);
      if (st) tracer(st.lignes, ys);
      s += `<line class="croix" x1="0" x2="0" y1="${t1}" y2="${y0}" visibility="hidden"/><rect class="zone" x="${mg}" y="0" width="${f1(W - mg - md)}" height="${H}"/></svg>`;
      cont.innerHTML = s;
      const el = cont.querySelector("svg"), croix = el.querySelector(".croix"), t = infobulle(cont);
      brancher(el, n, (ev) => { const r = el.getBoundingClientRect(), px = (ev.clientX - r.left) * (W / r.width); return Math.max(0, Math.min(n - 1, Math.floor((px - mg) / slot))); },
        (i) => {
          croix.setAttribute("x1", f1(xc(i))); croix.setAttribute("x2", f1(xc(i))); croix.setAttribute("visibility", "visible");
          t.innerHTML = cfg.bulle(i); t.hidden = false;
          const k = el.getBoundingClientRect().width / W; placer(t, xc(i) * k, W * k);
        },
        () => { croix.setAttribute("visibility", "hidden"); t.hidden = true; });
    };
    dessiner();
    D.graphiques.push(dessiner);
  }
  /* Barres verticales empilées : cfg = { n, H, titre, piles(i) -> [{ v, c }], nomme(i, slot) -> texte ou null,
     etiquette(i) -> texte ou null, bulle(i) -> html, bande(i) }. 2 px de fond entre deux segments d'une pile. */
  function barres(cont, cfg) {
    const dessiner = () => {
      const W = Math.max(240, Math.floor(cont.clientWidth) || 480), H = cfg.H || 168, n = cfg.n;
      const tot = (i) => cfg.piles(i).reduce((a, q) => a + (q.v || 0), 0);
      const e = echelle(0, Math.max(0, ...Array.from({ length: n }, (_, i) => tot(i))), 3);
      const mg = Math.max(30, Math.ceil(Math.max(...e.ticks.map((t) => fmtAxe(t, e).length)) * 6.3) + 11), m = { d: 6, h: 16, b: 22 };
      const y0 = H - m.b, y = (v) => m.h + (e.max - v) * (y0 - m.h) / (e.max || 1), slot = (W - mg - m.d) / n, w = Math.max(2, Math.min(24, slot - (slot > 12 ? 5 : 2)));
      let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" tabindex="0" aria-label="${esc(cfg.titre)} Flèches gauche et droite pour lire barre par barre, Échap pour quitter.">`;
      for (let i = 0; i < n; i++) if (cfg.bande && cfg.bande(i)) s += `<rect class="bande" x="${f1(mg + i * slot)}" y="${m.h}" width="${f1(slot)}" height="${y0 - m.h}"/>`;
      for (const t of e.ticks) s += `<line class="${t ? "grille" : "axe"}" x1="${mg}" x2="${W - m.d}" y1="${f1(y(t))}" y2="${f1(y(t))}"/><text class="tick" x="${mg - 7}" y="${f1(y(t) + 4)}" text-anchor="end">${fmtAxe(t, e)}</text>`;
      for (let i = 0; i < n; i++) {
        const x = mg + i * slot + (slot - w) / 2, ps = cfg.piles(i).filter((q) => q.v > 0);
        let base = 0;
        ps.forEach((q, k) => {
          const yb = y(base) - (k ? 2 : 0), yt = y(base + q.v); base += q.v;
          if (yb - yt < .5) return;
          s += k === ps.length - 1 ? `<path data-i="${i}" d="${chemBarre(x, w, yt, yb)}" fill="${q.c}"/>` : `<rect data-i="${i}" x="${f1(x)}" y="${f1(yt)}" width="${f1(w)}" height="${f1(yb - yt)}" fill="${q.c}"/>`;
        });
        const lib = cfg.nomme(i, slot); if (lib) s += `<text class="tick" x="${f1(mg + i * slot + slot / 2)}" y="${H - 6}" text-anchor="middle">${esc(lib)}</text>`;
        const et = cfg.etiquette && cfg.etiquette(i);
        if (et) { const cx = mg + i * slot + slot / 2, demi = et.length * 3.3; s += `<text class="etiquette" x="${f1(Math.max(mg + demi, Math.min(W - m.d - demi, cx)))}" y="${f1(Math.max(10, y(tot(i)) - 6))}" text-anchor="middle">${esc(et)}</text>`; }
      }
      for (let i = 0; i < n; i++) s += `<rect class="zone" data-z="${i}" x="${f1(mg + i * slot)}" y="0" width="${f1(slot)}" height="${H}"/>`;
      cont.innerHTML = s + "</svg>";
      const el = cont.querySelector("svg"), t = infobulle(cont);
      const marquer = (i, oui) => el.querySelectorAll(`[data-i="${i}"]`).forEach((b) => b.classList.toggle("survol", oui));
      let dernier = -1;
      brancher(el, n, (ev) => { const z = ev.target.closest && ev.target.closest(".zone"); return z ? Number(z.dataset.z) : null; },
        (i) => { if (dernier >= 0) marquer(dernier, false); dernier = i; marquer(i, true); t.innerHTML = cfg.bulle(i); t.hidden = false; const k = el.getBoundingClientRect().width / W; placer(t, (mg + i * slot + slot / 2) * k, W * k); },
        () => { if (dernier >= 0) marquer(dernier, false); dernier = -1; t.hidden = true; });
    };
    dessiner();
    D.graphiques.push(dessiner);
  }
  let minuteur = null;
  window.addEventListener("resize", () => { clearTimeout(minuteur); minuteur = setTimeout(() => D.graphiques.forEach((f) => f()), 150); });

  // ------------------------------------------------------------- journées, fenêtres
  function joursFenetre(fenetre) {
    const js = D.meta.journees.map((j) => j.jour);
    return fenetre === "tout" || !fenetre ? js : js.slice(-Number(fenetre));
  }
  const journee = (jour) => D.meta.journees.find((j) => j.jour === jour) || null;
  const noteJour = (jour) => { const j = journee(jour); return j && !j.complet ? `<div class="n">${j.en_cours ? "Journée en cours" : "Collecte incomplète"} : ${heuresTxt(j.heures)} relevées</div>` : ""; };

  // ------------------------------------------------------- tables d'objets
  /* En-tête de liste : cols = [{ t, num, tri, aide, alt }]. Le tri actif porte une flèche. alt = { tri, t, titre } : un
     second tri de la même colonne, en petit bouton à côté du libellé (la marge nette « en % » de l'artisanat, 02/12/2026). */
  function entetes(cols, triActif) {
    return `<thead><tr>${cols.map((c) => {
      const actif = c.tri && (c.tri === triActif || (c.tri === "hausse" && triActif === "baisse"));
      const lib = esc(c.t) + (actif ? (triActif === "baisse" ? " ▴" : " ▾") : "");
      const choisi = !!c.alt && c.alt.tri === triActif;
      const alt = c.alt ? `<button type="button" class="tri alt${choisi ? " choisi" : ""}" data-tri="${c.alt.tri}" title="${esc(c.alt.titre || "Trier")}" aria-pressed="${choisi}">${esc(c.alt.t)}${choisi ? " ▾" : ""}</button>` : "";
      return `<th scope="col" class="${c.num ? "num" : ""}${actif ? " actif" : ""}">${c.tri ? `<button type="button" class="tri" data-tri="${c.tri}" title="Trier">${lib}</button>` : lib}${alt}${c.aide ? " " + aide(c.aide) : ""}</th>`;
    }).join("")}</tr></thead>`;
  }
  const blocNom = (o, sous) => {
    const lien = `<a class="nom ${qcl(o.qual)}" href="#/objet/${o.id}" title="${esc(QUAL_LIB[o.qual] || "")}">${esc(o.nom)}</a>`, c = etqCampObj(o.id);
    return `<div>${c ? `<div class="nom-l">${lien}${c}</div>` : lien}${sous ? `<span class="en">${sous}</span>` : ""}</div>`;
  };
  const sousNom = (o) => esc([o.en, o.sc || o.classe].filter(Boolean).join(" · "));
  /* Une ligne d'objet des listes (classement, recherche, favoris) : cinq cellules.
     x = { o, med, pl, vj, valj, taux, depj, infos } ; extra = [libellé, html] montré à la place de la courbe sur téléphone. */
  function ligneObjet(x, extra, secEcoul) {
    const o = x.o;
    return `<tr data-lien="#/objet/${o.id}"${x.infos ? ` title="${esc(x.infos)}"` : ""}>
      <td class="c-objet"><div class="obj">${boutonEpingle(o)}${blocNom(o, sousNom(o) + etqBis(o.id, x.bis))}</div></td>
      <td class="c-tete num">${pieces(x.med)}${nb(x.pl) ? `<span class="sec">moins cher en vente ${pieces(x.pl)}</span>` : ""}</td>
      <td class="c-a${extra ? " avec-extra" : ""}">${celluleTendance(o)}${extra ? `<div class="extra"><span>${esc(extra[0])}</span> ${extra[1]}</div>` : ""}</td>
      <td class="c-b num"><b>${fmtQ(x.vj)}</b><span class="u">${NBSP}/j</span>${nb(x.valj) ? `<span class="sec">${montant(x.valj)} par jour</span>` : ""}</td>
      <td class="c-c">${jauge(x.taux)}${secEcoul || (nb(x.depj) ? `<span class="sec">${fmtQ(x.depj)} déposés par jour</span>` : "")}</td></tr>`;
  }
  const COLS_OBJETS = () => [{ t: "Objet", tri: "nom" }, { t: "Prix vendu", num: true, tri: "med", aide: "mediane" },
    D.courbes ? { t: `Prix sur ${nCourbe()} jours`, tri: "hausse", aide: "courbe" } : { t: "Tendance", tri: "hausse", aide: "tendance" },
    { t: "Vendus par jour", num: true, tri: "vendus", aide: "ventes" }, { t: "Part vendue", tri: "taux", aide: "ecoulement" }];
  const ligneRien = (texte) => `<tr><td colspan="5" class="rien">${esc(texte)}</td></tr>`;
  const deIndex = (o) => ({ o, med: o.mv7, pl: o.pl, vj: o.vj, valj: o.valj, taux: o.taux, depj: o.dep,
    infos: `${classeTexte(o) || "classe inconnue"} · vu du ${dateFr(o.premier, true)} au ${dateFr(o.dernier, true)}` });

  // ------------------------------------------------------------------ accueil
  function rang(o, opt = {}) {
    const vis = opt.vis != null ? opt.vis : (D.courbes ? mini(courbe(o.id) || [], { w: 84, h: 24, label: `Prix médian vendu de ${o.nom} sur ${nCourbe()} jours` }) : "");
    return `<div class="rang${opt.retirable ? " x" : ""}${vis ? "" : " sans-vis"}" data-lien="#/objet/${o.id}">${blocNom(o, esc(o.en))}${vis ? `<span class="r-vis">${vis}</span>` : ""}<span class="r-prix">${pieces(opt.prix)}</span><span class="r-val">${opt.val}</span>`
      + (opt.retirable ? boutonEpingle(o) : "") + "</div>";
  }
  const rangVar = (o, retirable) => rang(o, { retirable, prix: D.courbes ? (dernierCours(o.id) ?? o.mv1) : o.mv1,
    val: D.courbes ? variation(var14(o.id), null, `Sur ${nCourbe()} jours`) : variation(o.tend, null, "Dernier jour contre la médiane des 7 jours") });
  const rangStock = (o) => rang(o, { vis: `${fmtQ(o.vj)} par jour`, prix: o.mv7, val: `<span class="stock" title="${fmtN(o.st)} en vente, médiane des relevés du jour">${fmtN(o.hs, 1)}${NBSP}h</span>` });
  /* Tension du marché (02/12/2026) : score de la dernière journée complète, « forte » quand la règle forte tient. */
  const tensionTxt = (o) => nb(o.tn) ? `${o.tn}/4${o.tdeja ? ", déjà en hausse" : o.tforte ? ", forte" : ""}` : VIDE;
  /* Accueil « Maintenant » (05/12/2026, refonte validée par Emmanuel : simplifier l'accès aux informations). Ce que le
     lecteur peut faire tout de suite d'après son profil (métiers, niveaux, camp, remise) : ses favoris et ce
     qu'il ramasse, avec le prix auquel poster ; ce qu'il sait fabriquer et qui vaut le coup ; ce qui se tend. En tête,
     les tuiles du marché du jour (retour demandé par Emmanuel le 06/12/2026) ; ce qui monte, baisse ou manque est sur
     la page Marché. Aucune donnée nouvelle : l'index, data/farm.json,
     data/artisanat.json, et la fiche de chaque objet montré pour son prix conseillé (une quinzaine au plus). */
  const lMn = (lien, nomHtml, detail, grand, sous) => `<div class="mn-l" data-lien="${lien}"><div class="mn-n">${nomHtml}<span class="mn-d">${detail}</span></div><div class="mn-v"><span class="mn-g">${grand}</span>${sous || ""}</div></div>`;
  const nomMn = (o) => `<a class="nom ${qcl(o.qual)}" href="#/objet/${o.id}">${esc(o.nom)}</a>`;
  /* La ligne du bloc « Ça se tend » : en grand le moins cher en vente, dessous le dernier prix vendu. */
  const rangTension = (o) => lMn(`#/objet/${o.id}`, nomMn(o), `vendu ${pieces(o.mv1 ?? o.mv7)} · ${fmtQ(o.vj)} par jour`, pieces(o.pl),
    `<span class="tn-pill${o.tforte ? " fort" : ""}" title="Tension de la dernière journée complète : ${o.tn} conditions sur 4${o.tforte ? ", signal fort" : ""}">${o.tn} sur 4${o.tforte ? ", fort" : ""}</span>`);
  /* Une ligne « à poster » : en grand le prix conseillé de la fiche, la pastille dit en combien de temps il part. Le
     prix vendu des 7 jours tient la place tant que la fiche n'est pas lue, et la garde si elle n'a pas de conseil. */
  const ligneAPoster = (o) => lMn(`#/objet/${o.id}`, nomMn(o), `<span data-mnd="${o.id}">${fmtQ(o.vj)} vendus par jour</span>`, `<span data-mng="${o.id}">${pieces(o.mv7)}</span>`, `<span data-mnp="${o.id}"></span>`);
  function conseilMn(o, doc) {
    const c = doc && doc.conseil && nb(doc.conseil.prix) ? doc.conseil : null, v = verdictDe(o, c), d = c ? delaiTxt(c.delai_h) : null;
    const h = doc && Array.isArray(doc.heures) ? doc.heures.filter(nb).slice(0, 3) : [];
    const sous = v === 2 ? '<span class="mn-pil mal">se vend mal</span>' : `<span class="mn-pil ${v === 0 ? "vite" : "lent"}">${d ? "part en " + d : v === 0 ? "se vend vite" : "se vend lentement"}</span>`;
    const detail = [c && nb(c.duree_h) ? `poster ${fmtN(c.duree_h)}${NBSP}h` : "prix vendu sur 7 jours", h.length ? `pics à ${h.map((x) => x + NBSP + "h").join(", ")}` : ""].filter(Boolean).join(" · ");
    return { prix: c ? c.prix : o.mv7, detail, sous };
  }
  async function poserConseils(ids, vivant) {
    await Promise.all([...new Set(ids)].map(async (id) => {
      const o = D.parId.get(id), doc = await chargerFacultatif(`data/objets/${id}.json`);
      if (!o || !vivant()) return;
      const x = conseilMn(o, doc);
      $$(`[data-mng="${id}"]`).forEach((el) => { el.innerHTML = pieces(x.prix); });
      $$(`[data-mnd="${id}"]`).forEach((el) => { el.innerHTML = x.detail; });
      $$(`[data-mnp="${id}"]`).forEach((el) => { el.outerHTML = x.sous; });
    }));
  }
  const ligneRecetteMn = (x) => lMn(`#/recette/${x.spell}`, `<a class="nom ${qcl((D.parId.get(x.pid) || {}).qual)}" href="#/recette/${x.spell}">${esc(x.nom)}</a>`,
    `${esc(metierFr(x.metier))}${x.niv ? NBSP + fmtN(x.niv) : ""}${x.et ? " " + etoilesHtml(x.et) : ""} · ${fmtQ(x.vj)} vendus par jour${x.fragile ? ' <span class="etq-f" title="Rentable au prix vendu des 7 jours, à perte au moins cher en vente du moment">marge fragile</span>' : ""}${x.rh != null ? " " + etqRecharge(x.rh) : ""}${x.lies ? " " + x.lies : ""}`,
    `<span class="mn-plus">+${pieces(x.marge)}</span>`, '<span class="mn-e">par fabrication</span>');
  /* Les recettes de l'accueil : rentables, à portée du camp et du niveau du lecteur, et qui valent le coup. */
  function recettesMn(art) {
    return tab(art.colonnes, art.lignes).filter((r) => r.etat === "rentable" && nb(r.marge) && r.cout > 0 && r.marge / r.cout >= COUP.marge && (r.marche_j || 0) >= COUP.marche
      && !horsCamp(r.camp) && !horsCamp(campObjet(r.produit)) && (niveauDe(r.metier) == null || !nb(r.niveau) || r.niveau <= niveauDe(r.metier)))
      .map((r) => { const note = etoilesDe(r.spell); return { spell: r.spell, metier: String(r.metier), nom: r.produit_nom || r.nom_en || "recette " + r.spell, pid: r.produit, niv: r.niveau, marge: r.marge, vj: r.vendus_j || 0, marche: r.marche_j || 0, rh: r.recharge_h ?? null, fragile: !!r.fragile, et: note ? note[0] : 0, lies: etqLies(art, r.composants) }; })
      .sort((a, b) => b.marche - a.marche);
  }
  const carteMn = (id, t, cleAide, lien, lienTxt, sous, corps) => `<section class="carte mn" aria-labelledby="t-${id}"><div class="carte-tete"><h2 id="t-${id}">${t}</h2>${cleAide ? aide(cleAide) : ""}${lien ? `<a class="lien" href="${lien}">${lienTxt}</a>` : ""}</div><p class="carte-sous" id="s-${id}">${sous}</p><div id="a-${id}">${corps}</div></section>`;
  const listeFr = (xs) => xs.length > 1 ? xs.slice(0, -1).join(", ") + " et " + xs[xs.length - 1] : xs.join("");
  async function vueAccueil(vivant) {
    const vue = $("#vue"), m = D.meta;
    titre("");
    const metiersConnus = D.meta.metiers || {}, mes = mesMetiers.filter((k) => metiersConnus[k]);
    const mesRam = mes.filter((k) => RAMASSE.includes(k)), mesFab = mes.filter((k) => !RAMASSE.includes(k));
    const profil = mes.length ? `<div class="mn-profil">${mes.map((k) => `<span class="mn-m">${esc(metierFr(k))}${niveauDe(k) != null ? `<small>${fmtN(niveauDe(k))}</small>` : ""}</span>`).join("")}<a class="lien" href="#/profil">Régler mon profil</a></div>`
      : `<div class="mn-profil vide-p"><span>Indiquez vos métiers et leur niveau : l'accueil ne montrera que ce qui vous concerne.</span><a class="bouton" href="#/profil">Régler mon profil</a></div>`;
    const pins = epingles.map((i) => D.parId.get(i)).filter(Boolean);
    const carteMes = pins.length ? carteMn("mes", "Favoris", "mes", "#/mes-objets", pins.length > 8 ? `Les ${fmtN(pins.length)} favoris` : "Tout voir", "En grand, le prix auquel poster maintenant", pins.slice(0, 8).map(ligneAPoster).join(""))
      : carteMn("mes", "Favoris", "mes", "", "", "Aucun favori pour l'instant", '<p class="vide">Touchez l\'étoile d\'un objet, dans une liste ou sur sa fiche : il s\'affichera ici avec le prix auquel le poster.</p>');
    const tension = D.index.filter((o) => soutenu(o) && nb(o.tn) && o.tn >= 3 && !o.tdeja).sort((a, b) => (b.tforte - a.tforte) || (b.tn - a.tn) || (b.valj - a.valj));
    const attente = '<p class="vide">Chargement…</p>';
    vue.innerHTML = `
      <div class="titre-page"><h1>Que faire maintenant</h1><p class="sous">Hôtel des ventes de la Horde, ${esc(dateFr(m.dernier_jour))}</p></div>
      ${tuilesMarche(true)}
      ${profil}
      <div class="blocs mn-blocs">
        ${pins.length ? carteMes : ""}
        ${carteMn("vendre", "À vendre", "aVendre", "#/farm", "Tout ce qui se ramasse", mesRam.length ? `Ce que rapporte${mesRam.length > 1 ? "nt" : ""} ${esc(listeFr(mesRam.map((k) => RAMASSE_LE[k] || metierFr(k))))} : en grand, le prix auquel poster` : "Ce qui rapporte le plus à récolter, à dépecer ou à pêcher : en grand, le prix auquel poster", attente)}
        ${carteMn("fabriquer", "À fabriquer", "aFabriquer", "#/artisanat", "Toutes les recettes", "En grand, ce que laisse une fabrication", attente)}
        ${carteMn("tension", "Ça se tend", "tension", "#/tension", tension.length > 3 ? `Les ${fmtN(tension.length)} objets` : "Tout voir", `Hausse probable demain : si vous en avez, attendez ; s'il vous en faut, achetez maintenant. En grand, le moins cher en vente`, tension.slice(0, 3).map(rangTension).join("") || '<p class="vide">Rien ne se tend aujourd\'hui parmi les objets aux ventes soutenues.</p>')}
        ${pins.length ? "" : carteMes}
      </div>`;
    majEpingles();
    const aPoser = pins.slice(0, 8).map((o) => o.id);
    const [farm, artBrut] = await Promise.all([chargerFacultatif("data/farm.json"), chargerFacultatif("data/artisanat.json")]);
    if (!vivant()) return;
    /* À vendre : ce que le lecteur ramasse, à son niveau, deux objets par métier ; sans métier de ramassage au profil, le
       meilleur de tout ce qui se ramasse. */
    const elV = $("#a-vendre");
    if (elV) {
      const F = farm && Array.isArray(farm.lignes) ? tab(farm.colonnes, farm.lignes).map((r) => ({ o: D.parId.get(r.id), metier: r.metier != null ? String(r.metier) : "", noeud: r.niveau_noeud, marche: marcheFarm(r) })).filter((x) => x.o).sort((a, b) => b.marche - a.marche) : [];
      const aNiveau = (x) => niveauDe(x.metier) == null || !nb(x.noeud) || x.noeud <= niveauDe(x.metier);
      const choisis = mesRam.length ? mesRam.flatMap((k) => F.filter((x) => x.metier === k && aNiveau(x)).slice(0, mesRam.length > 1 ? 2 : 4)).sort((a, b) => b.marche - a.marche).slice(0, 6) : F.filter((x) => x.metier).slice(0, 4);
      elV.innerHTML = choisis.map((x) => ligneAPoster(x.o)).join("") || `<p class="vide">${farm ? "Rien de ce que vous ramassez ne se vend assez en ce moment." : "La liste de ce qui se ramasse n'est pas disponible."}</p>`;
      aPoser.push(...choisis.map((x) => x.o.id));
    }
    /* À fabriquer : la meilleure recette de chaque métier du lecteur ; sans métier de fabrication au profil, de chaque métier. */
    const elF = $("#a-fabriquer"), art = avecRemise(artBrut);
    if (elF) {
      const R = art && Array.isArray(art.lignes) ? recettesMn(art) : [], vus = new Set(), meilleures = [];
      for (const x of R) { if ((mesFab.length && !mesFab.includes(x.metier)) || vus.has(x.metier)) continue; vus.add(x.metier); meilleures.push(x); }
      const sansNiveau = mesFab.length > 0 && mesFab.every((k) => niveauDe(k) == null);
      const sousF = $("#s-fabriquer");
      if (sousF) sousF.textContent = (mesFab.length ? "La meilleure recette de chacun de vos métiers" + (sansNiveau ? ", tous niveaux" : ", à votre niveau") : "La meilleure recette de chaque métier") + " : en grand, ce que laisse une fabrication";
      elF.innerHTML = (meilleures.slice(0, 4).map(ligneRecetteMn).join("") || `<p class="vide">${art ? "Rien ne vaut le coup à votre niveau aujourd'hui." : "La liste des recettes n'est pas disponible."}</p>`)
        + (sansNiveau ? '<p class="vide">Indiquez vos niveaux de métier pour ne voir que ce que vous savez fabriquer. <a href="#/profil">Régler mon profil</a></p>' : "");
    }
    await poserConseils(aPoser, vivant);
  }

  // ------------------------------------------------------------------ profil
  /* Le profil du lecteur (05/12/2026) : ses métiers et leur niveau, son camp, sa remise chez les marchands, au même
     endroit. Tout reste dans le navigateur (hv-metiers, hv-niveaux, hv-camp, hv-remise). Saisir un niveau retient le métier. */
  function vueProfil() {
    titre("Mon profil");
    const tous = Object.entries(D.meta.metiers || {}).map(([k, v]) => [k, v.fr]).sort((a, b) => (RAMASSE.includes(a[0]) - RAMASSE.includes(b[0])) || a[1].localeCompare(b[1], "fr"));
    const autreCamp = monCamp === "horde" ? "alliance" : monCamp === "alliance" ? "horde" : null;
    $("#vue").innerHTML = `<div class="titre-page"><h1>Mon profil</h1><p class="sous">Il reste dans ce navigateur : rien n'est envoyé. Il règle l'accueil, « Ce que je ramasse », les recettes et les trajets des commissions.</p></div>
      <section class="carte" aria-labelledby="t-pf-m"><div class="carte-tete"><h2 id="t-pf-m">Mes métiers et leur niveau</h2>${aide("metiers")}</div>
        <p class="carte-sous">Touchez un métier pour le retenir. Le niveau, de 1 à ${NIV_MAX}, est facultatif : sans lui, rien n'est filtré.</p>
        <div class="pf-m">${tous.map(([k, v]) => `<div class="pf-l"><button type="button" class="puce" data-metier="${esc(k)}" aria-pressed="${mesMetiers.includes(k)}">${esc(v)}</button><span class="pf-t">${RAMASSE.includes(k) ? "ramassage" : "fabrication"}</span><label class="champ"><span>Niveau</span><input type="number" inputmode="numeric" min="1" max="${NIV_MAX}" step="1" data-niv="${esc(k)}" value="${niveauDe(k) ?? ""}" placeholder="${VIDE}" aria-label="Niveau en ${esc(v)}"></label></div>`).join("")}</div></section>
      <section class="carte" aria-labelledby="t-pf-c"><div class="carte-tete"><h2 id="t-pf-c">Mon camp</h2>${aide("camp")}</div>
        <p class="carte-sous">Les recettes et les objets réservés à l'autre camp sont grisés</p>
        <div class="puces" role="group" aria-label="Mon camp">${[["horde", "Horde"], ["alliance", "Alliance"], ["tous", "les deux"]].map(([k, v]) => `<button type="button" class="puce" data-camp="${k}" aria-pressed="${k === monCamp}">${v}</button>`).join("")}
          ${autreCamp ? `<button type="button" class="puce" id="pf-masque" aria-pressed="${masquerAutreCamp}">masquer les plans ${CAMPS[autreCamp]} dans l'Artisanat</button>` : ""}</div></section>
      <section class="carte" aria-labelledby="t-pf-r"><div class="carte-tete"><h2 id="t-pf-r">Ma remise chez les marchands</h2>${aide("remise")}</div>
        <p class="carte-sous">Selon votre réputation : elle baisse le coût des composants achetés au marchand</p>
        <div class="puces" role="group" aria-label="Ma remise chez les marchands">${REMISES.map((k) => `<button type="button" class="puce" data-remise="${k}" aria-pressed="${k === maRemise}">${k}${NBSP}%</button>`).join("")}</div></section>
      <section class="carte" aria-labelledby="t-pf-v"><div class="carte-tete"><h2 id="t-pf-v">Ma ville de départ</h2>${aide("trajet")}</div>
        <p class="carte-sous">L'hôtel des ventes d'où vous partez rendre vos commissions : il règle les temps de trajet de la page « Commissions »</p>
        <div class="puces" role="group" aria-label="Ma ville de départ">${VILLES.map(([k, v]) => `<button type="button" class="puce" data-ville="${k}" aria-pressed="${k === maVille}">${v}</button>`).join("")}</div></section>
      <p class="mn-marche"><a href="#/accueil">Retour à l'accueil</a> · <a href="#/mes-objets">Favoris${epingles.length ? " (" + fmtN(epingles.length) + ")" : ""}</a></p>`;
    $("#vue").querySelectorAll("[data-niv]").forEach((el) => el.addEventListener("change", () => {
      const k = el.dataset.niv, n = Math.round(Number(el.value));
      if (el.value !== "" && Number.isFinite(n) && n >= 1) {
        const v = Math.min(NIV_MAX, n); mesNiveaux.set(k, v); el.value = v;
        if (!mesMetiers.includes(k)) { mesMetiers = [...mesMetiers, k]; noterMetiers(); const b = $("#vue").querySelector(`.puce[data-metier="${k}"]`); if (b) b.setAttribute("aria-pressed", "true"); }
      } else { mesNiveaux.delete(k); el.value = ""; }
      noterNiveaux();
    }));
    $("#vue").querySelectorAll("[data-camp]").forEach((b) => b.addEventListener("click", () => { monCamp = b.dataset.camp; noterCamp(); router(); }));
    if ($("#pf-masque")) $("#pf-masque").addEventListener("click", () => { masquerAutreCamp = !masquerAutreCamp; noterCamp(); router(); });
  }

  // ------------------------------------------------------------------ marché
  /* Les tuiles du marché du jour : or échangé et unités vendues de la journée en cours, dernières 24 heures, annonces
     en vente, objets suivis. En tête de l'accueil (retour demandé par Emmanuel le 06/12/2026 ; avec `lien`, la tuile de
     l'or mène à la page Marché) et en tête de la page Marché. Tout vient de meta.json. */
  function tuilesMarche(lien) {
    const m = D.meta;
    const complets = (m.journees || []).filter((j) => j.complet), der = complets[complets.length - 1], prec = complets[complets.length - 2];
    const tuiles = [];
    const mar = m.marche || {};
    /* Le bloc s'appelle « aujourd'hui » : il montre en grand la journée en cours (non finalisée, c'est dit), comparée à la veille
       à la même heure quand les deux journées ont le même nombre de relevés, et rappelle dessous la dernière journée complète. */
    const cours = (m.journees || []).find((j) => j.en_cours) || null, ors = complets.slice(-14).map((j) => j.valeur);
    const veilleDe = (jour) => { const d = new Date(jour + "T12:00:00"); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); };
    const hier = !!(cours && der && der.jour === veilleDe(cours.jour));
    const courbe = ors.length > 1 ? mini(ors, { w: 190, h: 58, couleur: "var(--accent)", label: `Or échangé par jour sur ${ors.length} journées complètes` }) : "";
    const figure = courbe ? `<figure>${lien ? `<a href="#/marche" aria-label="Voir l'or échangé par jour sur 30 jours">${courbe}</a>` : courbe}<figcaption>${ors.length} jours<span class="pp"> complets</span></figcaption></figure>` : "";
    const lienOr = lien ? `<a class="lien-bloc" href="#/marche">Voir l'or échangé par jour sur 30 jours</a>` : "";
    const notesAno = [cours && noteAno(cours.jour, "Aujourd'hui"), der && noteAno(der.jour, hier ? "Hier" : dateFr(der.jour, true))].filter(Boolean).join("");
    if (cours) {
      const ec = mar.en_cours, comparable = ec && ec.jour === cours.jour && ec.veille_valeur > 0 && ec.releves > 0 && ec.veille_releves === ec.releves;
      const rappel = der ? `<div class="rappel"><span>${hier ? "Hier" : "Dernière journée complète"}, ${esc(dateFr(der.jour))}${hier ? ", journée complète" : ""} : <b>${montant(der.valeur)}</b></span>${prec && prec.valeur ? `<span class="nw">${variation(der.valeur / prec.valeur - 1)}</span><span>contre ${esc(dateFr(prec.jour))}, la journée complète précédente</span>${noteEcartees(m.journees, prec, der)}` : ""}</div>` : "";
      tuiles.push(`<div class="cle-t heros"><div><div class="l">Or échangé aujourd'hui, ${esc(dateFr(cours.jour))} ${aide("or")}</div><div class="h-tete"><div class="v">${montant(cours.valeur)}</div>${figure}</div>
        <div class="d"><span>Journée en cours, non finalisée : ${heuresTxt(cours.heures)} relevées sur 24</span></div>
        ${comparable ? `<div class="d">${variation(ec.valeur / ec.veille_valeur - 1)}<span>contre ${hier ? "hier" : esc(dateFr(ec.veille))} à la même heure</span></div>` : ""}
        ${rappel}${notesAno}${lienOr}</div></div>`);
      const cu = `<span>Journée en cours, non finalisée : ${heuresTxt(cours.heures)} relevées</span>`;
      tuiles.push(`<div class="cle-t"><div class="l">Unités vendues aujourd'hui ${aide("ventes")}</div><div class="v">${fmtN(cours.vendus)}</div><div class="d">${cu}</div>${der ? `<div class="d"><span>${hier ? "Hier" : esc(dateFr(der.jour, true))}, journée complète : ${fmtN(der.vendus)}</span></div>` : ""}</div>`);
    } else if (der) {
      tuiles.push(`<div class="cle-t heros"><div><div class="l">Or échangé, ${esc(dateFr(der.jour))} ${aide("or")}</div><div class="h-tete"><div class="v">${montant(der.valeur)}</div>${figure}</div>
        <div class="d"><span>Dernière journée complète, aucune journée en cours</span></div>
        ${prec && prec.valeur ? `<div class="d">${variation(der.valeur / prec.valeur - 1)}<span>contre ${esc(dateFr(prec.jour))}, la journée complète précédente</span>${noteEcartees(m.journees, prec, der)}</div>` : ""}
        ${notesAno}${lienOr}</div></div>`);
      tuiles.push(`<div class="cle-t"><div class="l">Unités vendues ${aide("ventes")}</div><div class="v">${fmtN(der.vendus)}</div><div class="d">${prec && prec.vendus ? variation(der.vendus / prec.vendus - 1) : ""}<span>${esc(dateFr(der.jour, true))}, journée complète</span></div></div>`);
    }
    if (nb(mar.valeur_24h)) tuiles.push(`<div class="cle-t"><div class="l">Dernières 24 heures ${aide("h24")}</div><div class="v">${montant(mar.valeur_24h)}</div><div class="d">${nb(mar.vendus_24h) ? `<span>${fmtN(mar.vendus_24h)} unités vendues</span>` : ""}</div></div>`);
    if (nb(mar.annonces)) tuiles.push(`<div class="cle-t"><div class="l">Annonces en vente ${aide("annonces")}</div><div class="v">${fmtN(mar.annonces)}</div><div class="d">${nb(mar.objets) ? `<span>${fmtN(mar.objets)} objets différents</span>` : ""}</div></div>`);
    tuiles.push(`<div class="cle-t"><div class="l">Objets suivis ${aide("suivis")}</div><div class="v">${fmtN(m.n_objets ?? D.index.length)}</div><div class="d"><span>${fmtN(D.index.filter((o) => o.vj > 0).length)} vendus en 7 jours</span></div></div>`);
    return `<div class="cles" data-n="${tuiles.length}">${tuiles.join("")}</div>`;
  }
  /* Le marché du jour (l'accueil du site jusqu'au 05/12/2026) : ce qui monte, baisse ou manque. Depuis le 06/12/2026, la
     page Marché affiche ces trois listes sous ses graphiques et pose elle-même les tuiles en tête (demande d'Emmanuel). */
  function marcheDuJour() {
    const cand = D.index.filter(soutenu).map((o) => ({ o, v: variationDe(o) })).filter((x) => nb(x.v));
    const monte = cand.filter((x) => x.v >= 0.005).sort((a, b) => b.v - a.v).slice(0, 5).map((x) => x.o);
    const baisse = cand.filter((x) => x.v <= -0.005).sort((a, b) => a.v - b.v).slice(0, 5).map((x) => x.o);
    const manque = D.index.filter((o) => soutenu(o) && hsUtile(o) != null && o.hs < SEUIL.manque_h).sort((a, b) => a.hs - b.hs).slice(0, 5);
    const sousVar = D.courbes ? `Prix médian vendu, variation sur ${nCourbe()} j` : "Prix du dernier jour contre la médiane des 7 jours";
    const bloc = (id, t, cleAide, lien, sous, corps) => `<section class="carte" aria-labelledby="t-${id}"><div class="carte-tete"><h2 id="t-${id}">${t}</h2>${aide(cleAide)}${lien ? `<a class="lien" href="${lien}">Tout voir</a>` : ""}</div><p class="carte-sous">${sous}</p><div id="a-${id}">${corps}</div></section>`;
    return `
      <div class="blocs md-blocs">
        ${bloc("monte", "Ce qui monte", D.courbes ? "monte" : "monteJ", "#/classement?tri=hausse&soutenu=1", sousVar, monte.map((o) => rangVar(o)).join("") || '<p class="vide">Aucune hausse parmi les objets aux ventes soutenues.</p>')}
        ${bloc("baisse", "Ce qui baisse", D.courbes ? "monte" : "monteJ", "#/classement?tri=baisse&soutenu=1", sousVar, baisse.map((o) => rangVar(o)).join("") || '<p class="vide">Aucune baisse parmi les objets aux ventes soutenues.</p>')}
        ${bloc("manque", "Ce qui manque", "manque", "#/classement?tri=stock&soutenu=1", "Peu d'heures de stock pour une demande forte", manque.map(rangStock).join("") || '<p class="vide">Rien ne manque : les objets aux ventes soutenues ont tous plus de 6 heures de stock.</p>')}
      </div>`;
  }

  // ------------------------------------------------------------------ or par jour
  /* La page Marché : les tuiles du jour, puis l'or échangé et les unités vendues jour par jour sur trente jours
     (meta.journees), puis ce qui monte, baisse ou manque (graphiques remontés au-dessus de ces listes le 06/12/2026, à la
     demande d'Emmanuel). La journée en cours et les journées de collecte incomplète sont montrées sous une bande
     grise et écartées des moyennes ; l'or par heure couverte permet de les comparer quand même aux autres. Deux mesures,
     deux graphiques : jamais deux échelles sur un axe. */
  function vueMarche() {
    const vue = $("#vue"), js = (D.meta.journees || []).slice(-30), n = js.length;
    titre("Le marché");
    const tete = `<div class="titre-page"><h1>Le marché aujourd'hui</h1><p class="sous">Hôtel des ventes de la Horde, ${esc(dateFr(D.meta.dernier_jour))}</p></div>`;
    if (!n) { vue.innerHTML = `${tete}<p class="rien">Aucune journée relevée.</p>`; return; }
    const complets = js.filter((j) => j.complet), cours = js.find((j) => j.en_cours) || null;
    const sept = complets.slice(-7), moy7 = sept.length ? Math.round(sept.reduce((a, j) => a + j.valeur, 0) / sept.length) : null;
    const parHeure = (j) => j.heures > 0 ? Math.round(j.valeur / j.heures) : null, OR = "var(--accent)";
    const meilleur = complets.length ? complets.reduce((a, j) => j.valeur > a.valeur ? j : a) : null;
    const parH = cours && parHeure(cours) != null && complets.length && parHeure(complets[complets.length - 1]) ? `Aujourd'hui, ${montant(parHeure(cours))} par heure relevée contre ${montant(parHeure(complets[complets.length - 1]))} la dernière journée complète. ` : "";
    const incomplet = js.some((j) => !j.complet);
    const legende = incomplet ? '<div class="legende"><span><span class="cle rect" style="background:var(--bg-3)"></span>collecte incomplète ou en cours</span></div>' : "";
    const etat = (j) => j.en_cours ? "en cours" : j.complet ? "complète" : "incomplète";
    const nomme = (i, slot) => etiquettesFin(n, slot, 44)(i) ? dateCourt(js[i].jour) : null;
    const note = (j) => j.complet ? "" : `<div class="n">${j.en_cours ? "Journée en cours" : "Collecte incomplète"} : ${heuresTxt(j.heures)} relevées</div>`;
    /* Journées repérées pour opérations étranges (meta.anomalies) : marque sur la barre, ligne de la bulle, colonne du tableau, liste sous le graphique. */
    const noteAnoB = (j) => { const a = anoJour(j.jour); return a ? `<div class="n">${a[0] >= 2 ? "Faussée sans le garde-fou" : "À regarder"} : ${esc(anoTexte(a))}</div>` : ""; };
    const rep = js.filter((j) => anoJour(j.jour)).reverse();
    const reperes = rep.length ? `<p class="ano-jours"><b>Journées repérées</b>${aide("anomalies")} ${rep.map((j) => { const a = anoJour(j.jour); return `<span class="ano-j"><a href="#/anomalies?jour=${j.jour}${a[1] ? "" : "&vue=comptees"}">${esc(dateFr(j.jour, true))}</a> ${anoPill(a)} <span>${esc(anoTexte(a))}${a[0] >= 2 ? `, sans quoi la journée aurait affiché ${esc(prixCourt(j.valeur + a[2]))}` : ""}</span></span>`; }).join("")}</p>` : "";
    vue.innerHTML = `
      ${tete}
      <p class="md-vers">Plus bas : <a href="#/marche" data-ancre="t-monte">Ce qui monte</a> · <a href="#/marche" data-ancre="t-baisse">Ce qui baisse</a> · <a href="#/marche" data-ancre="t-manque">Ce qui manque</a></p>
      ${tuilesMarche(false)}
      <section class="carte md-or" aria-labelledby="t-or"><div class="carte-tete"><h2 id="t-or">Or échangé par jour</h2>${aide("or")}</div>
        <p class="carte-sous">En pièces d'or, somme des ventes estimées de chaque journée, du ${esc(dateFr(js[0].jour, true))} au ${esc(dateFr(js[n - 1].jour, true))} (${n} jour${n > 1 ? "s" : ""} relevé${n > 1 ? "s" : ""}). ${parH}${moy7 != null ? `Moyenne des ${sept.length} dernières journées complètes : ${montant(moy7)} par jour` : ""}${meilleur ? `. Plus forte journée complète : ${esc(dateFr(meilleur.jour))}` : ""}.</p>
        ${legende}<div class="graphique" id="g-or"></div>${reperes}
        <details class="tableau-vue"><summary>Les mêmes données en tableau</summary><div class="tv-cadre"><table class="tv"><thead><tr><th scope="col">Jour</th><th scope="col">Or échangé</th><th scope="col">Unités vendues</th><th scope="col">Or par heure relevée</th><th scope="col">Heures relevées</th><th scope="col">Relevés</th><th scope="col">Journée</th><th scope="col">Opérations étranges</th></tr></thead><tbody>
          ${[...js].reverse().map((j) => `<tr><td>${esc(dateFr(j.jour, true))}</td><td>${montant(j.valeur)}</td><td>${fmtN(j.vendus)}</td><td>${parHeure(j) != null ? montant(parHeure(j)) : VIDE}</td><td>${heuresTxt(j.heures)}</td><td>${fmtN(j.releves)}</td><td>${etat(j)}</td><td>${anoJour(j.jour) ? `<a href="#/anomalies?jour=${j.jour}">${anoPill(anoJour(j.jour))}</a>` : ""}</td></tr>`).join("")}</tbody></table></div></details></section>
      <section class="carte" aria-labelledby="t-un"><div class="carte-tete"><h2 id="t-un">Unités vendues par jour</h2>${aide("ventes")}</div>
        <p class="carte-sous">Toutes les unités comptées vendues dans la journée, munitions comprises.</p>
        ${legende}<div class="graphique" id="g-un"></div></section>
      ${marcheDuJour()}`;
    /* Les trois liens du haut de la page : les listes sont sous les graphiques, à plus d'un écran du titre (06/12/2026).
       Leur adresse reste celle de la page : une ancre nue (#t-monte) serait lue par le routeur comme une page inconnue. */
    vue.querySelectorAll("[data-ancre]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const el = document.getElementById(a.dataset.ancre); if (!el) return;
      /* la liste s'arrête sous l'en-tête collant, dont la hauteur change avec la largeur de l'écran ; saut direct, sans
         défilement animé (à l'essai, un défilement animé ne partait pas toujours sur un écran de téléphone émulé) */
      const bloc = el.closest("section") || el, tete = document.querySelector(".tete");
      window.scrollTo(0, Math.max(0, window.scrollY + bloc.getBoundingClientRect().top - (tete ? tete.getBoundingClientRect().bottom : 0) - 10)); }));
    barres($("#g-or"), { n, H: 240, titre: "Or échangé par jour, en pièces d'or.", bande: (i) => !js[i].complet, piles: (i) => [{ v: js[i].valeur / 10000, c: OR }], nomme,
      /* Le signe d'une journée faussée sans le garde-fou passe avant l'étiquette de la plus forte journée : à moins de cinq
         barres l'une de l'autre, les deux textes se touchent sur un écran étroit, et le signe semblait viser la mauvaise barre. */
      etiquette: (i) => { const fort = (k) => { const a = anoJour(js[k].jour); return !!a && a[0] >= 2; };
        if (fort(i)) return "⚠";
        return meilleur && js[i] === meilleur && !js.some((_, k) => k !== i && Math.abs(k - i) <= 4 && fort(k)) ? `${fmtN(Math.round(js[i].valeur / 10000))} or` : null; },
      bulle: (i) => { const j = js[i]; return `<div class="t">${esc(dateFr(j.jour))}</div>` + rangee(OR, "Or échangé", montant(j.valeur)) + rangee(null, "Unités vendues", fmtN(j.vendus))
        + (parHeure(j) != null ? rangee(null, "Or par heure relevée", montant(parHeure(j))) : "") + rangee(null, "Heures relevées", `${heuresTxt(j.heures)}, ${fmtN(j.releves)} relevés`) + note(j) + noteAnoB(j); } });
    barres($("#g-un"), { n, H: 200, titre: "Unités vendues par jour.", bande: (i) => !js[i].complet, piles: (i) => [{ v: js[i].vendus, c: C.vendus }], nomme,
      bulle: (i) => { const j = js[i]; return `<div class="t">${esc(dateFr(j.jour))}</div>` + rangee(C.vendus, "Unités vendues", fmtN(j.vendus)) + rangee(null, "Or échangé", montant(j.valeur)) + note(j); } });
  }

  // ------------------------------------------------------------ opérations étranges
  /* Onglet « Anomalies » (04/12/2026, demande d'Emmanuel après une journée affichée à 11 millions de po pour une
     Rafaleuse posée au prix maximal de l'interface, retirée et comptée vendue). data/anomalies.json (site_anomalies.py)
     porte une ligne par opération étrange relevée par le collecteur (nature, traitement, prix affiché, prix courant) et
     le résumé de chaque journée ; meta.anomalies.jours garde les seules journées repérées, {jour: [niveau, nombre et or
     des annonces écartées par le garde-fou, nombre et or des ventes à regarder]}, pour les montrer sur l'accueil et sur
     la page de l'or par jour sans charger la liste. Niveau 2 : sans le garde-fou, le total de la journée aurait été
     faussé ; niveau 1 : à regarder. */
  const anoJour = (jour) => { const a = D.meta && D.meta.anomalies && D.meta.anomalies.jours; return a && Array.isArray(a[jour]) ? a[jour] : null; };
  const anoTexte = (a) => {
    const [, nGf, orGf, nCt, orCt] = a, t = [];
    if (nGf) t.push(`${fmtN(nGf)} annonce${nGf > 1 ? "s" : ""} à prix invraisemblable écartée${nGf > 1 ? "s" : ""} du compte (${prixCourt(orGf)})`);
    if (nCt) t.push(`${fmtN(nCt)} vente${nCt > 1 ? "s" : ""} à regarder (${prixCourt(orCt)})`);
    return t.join(", ");
  };
  const anoPill = (a) => a ? `<span class="tn-pill ${a[0] >= 2 ? "deja" : "moyen"}">${a[0] >= 2 ? "faussée sans le garde-fou" : "à regarder"}</span>` : "";
  const noteAno = (jour, quand) => { const a = anoJour(jour); return a ? `<div class="d ano-note"><a href="#/anomalies?jour=${jour}">${esc(quand)} : ${esc(anoTexte(a))}</a></div>` : ""; };
  const VUES_AN = [["jours", "Par journée"], ["ecartees", "Écartées du compte"], ["comptees", "Comptées, à regarder"]];
  const TRIS_AN = [["valeur", "Montant"], ["date", "Date"], ["rapport", "Rapport au prix courant"], ["nom", "Nom"]];
  const NATURE_AN = { prix_invraisemblable: "prix invraisemblable", grosse_vente: "grosse vente", prix_eleve: "prix élevé" };
  function ligneAn(x) {
    const o = x.o, nom = o ? `${boutonEpingle(o)}${blocNom(o, sousNom(o))}` : `<div>${lienExt(WH(x.id), "objet " + x.id)}</div>`;
    const etat = x.traitement === "garde_fou" ? '<span class="tn-pill deja">écartée par le garde-fou</span>'
      : x.traitement === "ecartee" ? '<span class="tn-pill">retrait probable</span>'
      : `<span class="tn-pill moyen">comptée : ${esc(NATURE_AN[x.nature] || x.nature)}</span>${x.type === "partiel" ? '<span class="sec">vente certaine</span>' : x.nature === "prix_invraisemblable" ? '<span class="sec">avant le garde-fou</span>' : ""}`;
    const courant = nb(x.ref) && x.ref > 0 ? `prix courant ${pieces(x.ref)}<span class="sec">${nb(x.rap) ? `${fmtN(x.rap >= 10 ? Math.round(x.rap) : x.rap, 1)} fois le prix courant` : ""}${nb(x.mc) ? `, ${fmtN(x.mc)} annonce${x.mc > 1 ? "s" : ""} moins chère${x.mc > 1 ? "s" : ""} restée${x.mc > 1 ? "s" : ""}` : ""}</span>` : '<span class="nd">pas de prix courant : seule annonce de l\'objet</span>';
    return `<tr${o ? ` data-lien="#/objet/${o.id}"` : ""}><td class="c-objet"><div class="obj">${nom}</div></td>
      <td class="c-tete num">${pieces(x.val)}<span class="sec">${x.q > 1 ? `${fmtN(x.q)} à ${esc(prixCourt(x.pu))}` : "un article"}</span></td>
      <td class="c-a">${courant}</td>
      <td class="c-b num">${esc(dateFr(x.jour, true))}<span class="sec">relevé de ${esc(x.heure)}</span></td>
      <td class="c-c">${etat}</td></tr>`;
  }
  async function vueAnomalies(p, vivant) {
    const vue = $("#vue");
    titre("Opérations étranges");
    vue.innerHTML = '<div class="titre-page"><h1>Opérations étranges</h1></div><p class="attente">Chargement…</p>';
    const doc = await chargerFacultatif("data/anomalies.json");
    if (!vivant()) return;
    if (!doc || !doc.jours || !Array.isArray(doc.lignes)) { vue.innerHTML = `<div class="titre-page"><h1>Opérations étranges</h1>${aide("anomalies")}</div><p class="attente">Le relevé des opérations étranges n'est pas encore produit par la chaîne.</p>`; return; }
    const S = Object.assign({ facteur: 40, moins_cheres_min: 10, valeur_min: 1000000, signal_facteur: 10, grosse_vente: 50000000, part_attention: 0.01, part_forte: 0.2 }, doc.seuils || {});
    const J = tab(doc.jours.colonnes, doc.jours.lignes);
    const L = tab(doc.colonnes, doc.lignes).map((x) => ({ ...x, o: D.parId.get(x.id) || null, val: x.q * x.pu, rap: nb(x.ref) && x.ref > 0 ? x.pu / x.ref : null }));
    const jourSel = J.some((j) => j.jour === p.get("jour")) ? p.get("jour") : "";
    const vu = VUES_AN.some(([k]) => k === p.get("vue")) ? p.get("vue") : jourSel ? "ecartees" : "jours";
    const tri = TRIS_AN.some(([k]) => k === p.get("tri")) ? p.get("tri") : "valeur";
    const ecartees = L.filter((x) => x.traitement !== "comptee"), comptees = L.filter((x) => x.traitement === "comptee");
    const sept = J.slice(-7), som = (k) => sept.reduce((a, j) => a + (j[k] || 0), 0), reperees = J.filter((j) => j.niveau >= 1), derR = reperees[reperees.length - 1];
    const tuile = (l, v, d) => `<div class="cle-t"><div class="l">${l}</div><div class="v">${v}</div><div class="d"><span>${d}</span></div></div>`;
    const depuis = doc.garde_fou_paris ? `${dateFr(doc.garde_fou_paris.slice(0, 10))} à ${doc.garde_fou_paris.slice(11, 16).replace(":", " h ")}` : "";
    const fois = fmtN(S.facteur), vmin = prixCourt(S.valeur_min);
    const lectures = {
      jours: `Une ligne par journée. L'or échangé est celui que le site affiche, annonces à prix invraisemblable écartées. Une journée est dite faussée sans le garde-fou quand l'or que lui seul écarte atteint ${fmtN(100 * S.part_forte)}${NBSP}% de son or échangé ; elle est à regarder à partir de ${fmtN(100 * S.part_attention)}${NBSP}%, pour l'or écarté par le garde-fou comme pour les ventes comptées qui sortent de l'ordinaire. Touchez une journée pour voir ses opérations.`,
      ecartees: `Annonces disparues à plus de ${fois} fois le prix courant de l'objet, alors qu'une annonce moins chère restait en vente : des retraits, pas des ventes. Écartée par le garde-fou : moins de ${fmtN(S.moins_cheres_min)} annonces moins chères restaient, la règle des retraits probables ne jouait pas, et l'annonce aurait été comptée vendue. Retrait probable : la règle d'origine l'écartait déjà ; seules celles de ${esc(vmin)} et plus sont listées.`,
      comptees: `Ventes comptées dans les totaux, qui sortent de l'ordinaire : un article à ${esc(prixCourt(S.grosse_vente))} et plus, un prix à plus de ${fmtN(S.signal_facteur)} fois le prix courant pour ${esc(vmin)} au moins, ou une annonce à prix invraisemblable comptée vendue avant le garde-fou${depuis ? `, en service depuis le ${esc(depuis)}` : ""}. Rien ne prouve qu'elles sont fausses : elles sont à regarder.` };
    const selJour = `<label class="champ"><span>Journée</span><select id="n-jour"><option value="">Toutes</option>${[...J].reverse().filter((j) => j.jour >= (doc.liste_depuis || "")).map((j) => `<option value="${j.jour}"${j.jour === jourSel ? " selected" : ""}>${esc(dateFr(j.jour, true))}</option>`).join("")}</select></label>`;
    const cell = (n, v) => n ? `${fmtN(n)}<span class="sec">${esc(prixCourt(v))}</span>` : `<span class="nd">${VIDE}</span>`;
    const tableJours = `<div class="tv-cadre"><table class="tv an"><thead><tr><th scope="col">Jour</th><th scope="col">Or échangé</th><th scope="col">Écartées par le garde-fou</th><th scope="col">Écartées par la règle des retraits</th><th scope="col">Comptées, à regarder</th><th scope="col">Repère</th></tr></thead><tbody>
      ${[...J].reverse().map((j) => { const a = j.niveau >= 1 ? [j.niveau] : null, n = j.n_gf + j.n_ec + j.n_ct;
        return `<tr${n ? ` data-lien="#/anomalies?jour=${j.jour}${j.n_gf + j.n_ec ? "" : "&vue=comptees"}"` : ""}><td>${esc(dateFr(j.jour, true))}</td><td>${nb(j.or) ? montant(j.or) : VIDE}${j.niveau >= 2 && nb(j.or) ? `<span class="sec">${esc(prixCourt(j.or + j.or_gf))} sans le garde-fou</span>` : ""}</td><td>${cell(j.n_gf, j.or_gf)}</td><td>${cell(j.n_ec, j.or_ec)}</td><td>${cell(j.n_ct, j.or_ct)}</td><td>${anoPill(a)}</td></tr>`; }).join("")}</tbody></table></div>`;
    vue.innerHTML = `
      <div class="titre-page"><h1>Opérations étranges</h1>${aide("anomalies")}<p class="sous">Annonces à prix invraisemblable et ventes hors de l'ordinaire, relevées depuis le ${esc(dateFr(doc.premier_jour || D.meta.premier_jour))}</p></div>
      <p class="tn-intro">Une annonce qui disparaît avant sa fin est comptée vendue. Certaines sont posées à un prix sans rapport avec le marché, jusqu'au prix le plus haut que l'interface accepte, puis retirées : comptées, elles fausseraient l'or échangé de la journée. Le garde-fou écarte du compte toute annonce partie à plus de ${fois} fois le prix courant de l'objet (le premier quartile des annonces du relevé précédent) alors qu'une annonce moins chère reste en vente${depuis ? `. Il est en service depuis le ${esc(depuis)}` : ""}.</p>
      <div class="tuiles">
        ${tuile(`Écartées par le garde-fou ${aide("anomalies")}`, fmtN(som("n_gf")), `${esc(prixCourt(som("or_gf")))} affichés, sur ${sept.length} jours`)}
        ${tuile("Écartées par la règle des retraits", fmtN(som("n_ec")), `${esc(prixCourt(som("or_ec")))} affichés, annonces de ${esc(vmin)} et plus`)}
        ${tuile("Comptées, à regarder", fmtN(som("n_ct")), `${esc(prixCourt(som("or_ct")))} sur ${sept.length} jours`)}
        ${tuile("Journées repérées", fmtN(reperees.length), derR ? `la dernière : ${esc(dateFr(derR.jour, true))}, ${derR.niveau >= 2 ? "faussée sans le garde-fou" : "à regarder"}` : `aucune sur ${fmtN(J.length)} journées`)}
      </div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="Liste">${VUES_AN.map(([k, v]) => `<button type="button" class="puce" data-nvue="${k}" aria-pressed="${k === vu}">${v}${k === "jours" ? "" : ` <span class="puce-n">${fmtN((k === "ecartees" ? ecartees : comptees).filter((x) => !jourSel || x.jour === jourSel).length)}</span>`}</button>`).join("")}</div>
      </div>
      ${vu === "jours" ? "" : `<div class="barre">${selJour}
        <label class="champ"><span>Tri</span><select id="n-tri">${TRIS_AN.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="n-q" value="${esc(p.get("q") || "")}" placeholder="nom français ou anglais"></label>
        <span class="compte" id="n-compte" role="status"></span></div>`}
      <p class="tn-lecture">${lectures[vu]}</p>
      ${vu === "jours" ? `<section class="carte">${tableJours}</section>` : `<div class="liste-cadre"><table class="liste tn an">${entetes([{ t: "Objet", tri: "nom" }, { t: "Montant affiché", num: true, tri: "valeur" }, { t: "Prix courant", tri: "rapport" }, { t: "Relevé", num: true, tri: "date" }, { t: "Traitement" }], tri)}<tbody id="n-corps"></tbody></table></div><div class="centre" id="n-plus"></div>`}`;
    vue.querySelectorAll("[data-nvue]").forEach((b) => b.addEventListener("click", () => majHash({ vue: b.dataset.nvue === "jours" && !jourSel ? "" : b.dataset.nvue, jour: b.dataset.nvue === "jours" ? "" : jourSel, tri: "", q: "" })));
    if (vu === "jours") return;
    $("#n-jour").addEventListener("change", (e) => majHash({ jour: e.target.value, vue: vu }));
    $("#n-tri").addEventListener("change", (e) => majHash({ tri: e.target.value === "valeur" ? "" : e.target.value }));
    D.surTri = (t) => majHash({ tri: t === "valeur" ? "" : t });
    const parVal = (a, b) => b.val - a.val, quand = (x) => x.jour + " " + x.heure;
    const cmp = { valeur: parVal, date: (a, b) => quand(b).localeCompare(quand(a)) || parVal(a, b), rapport: (a, b) => ((b.rap ?? -1) - (a.rap ?? -1)) || parVal(a, b),
      nom: (a, b) => (a.o ? a.o.nom : "~").localeCompare(b.o ? b.o.nom : "~", "fr") || parVal(a, b) }[tri];
    const base = (vu === "ecartees" ? ecartees : comptees).filter((x) => !jourSel || x.jour === jourSel);
    let filtre = p.get("q") || "", limite = 200;
    const rendre = () => {
      const fq = norm(filtre.trim());
      let sel = base.filter((x) => !fq || (x.o ? x.o.k.includes(fq) : String(x.id).includes(fq)));
      sel.sort(cmp);
      const total = sel.length, or = sel.reduce((a, x) => a + x.val, 0); sel = sel.slice(0, limite);
      $("#n-corps").innerHTML = sel.map(ligneAn).join("") || ligneRien(vu === "ecartees" ? "Aucune annonce écartée sur cette sélection." : "Aucune vente à regarder sur cette sélection.");
      $("#n-compte").textContent = `${fmtN(total)} opération${total > 1 ? "s" : ""}, ${prixCourt(or)}${total > limite ? `, ${fmtN(limite)} affichées` : ""}`;
      $("#n-plus").innerHTML = total > limite ? `<button type="button" class="bouton" id="n-encore">Afficher la suite (${fmtN(total - limite)} de plus)</button>` : "";
      const b = $("#n-encore"); if (b) b.addEventListener("click", () => { limite += 200; rendre(); });
      majEpingles();
    };
    rendre();
    $("#n-q").addEventListener("input", (e) => { filtre = e.target.value; limite = 200; noterParam("q", filtre.trim()); rendre(); });
  }

  // ------------------------------------------------------------------- en tension
  /* Page « En tension » (02/12/2026 au soir, demande d'Emmanuel : une section qui liste les produits en tension).
     data/tension.json porte, pour la dernière journée complète, une ligne par objet noté (score, règle forte, déjà en
     hausse, les quatre mesures, ventes, or, médiane, plancher, variation sur la veille) et le bilan de la veille (les
     objets notés la veille, avec leur médiane du lendemain). Trois listes : « Se tend » (trois conditions au moins, pas
     déjà en hausse, fortes d'abord), « Déjà parti » (le saut est fait : vendre, pas acheter), « Les alertes d'hier » (la
     règle jugée en continu, contre les objets notés quelconques). */
  const VUES_TN = [["tend", "Se tend"], ["deja", "Déjà parti"], ["bilan", "Les alertes d'hier"]];
  /* Prix instable (02/12/2026) : une variation d'un jour sur l'autre ne se lit pas quand l'une des deux médianes vendues
     est à plus de TN_INSTABLE fois de la médiane vendue des 7 jours, au-dessus ou en dessous (les Commissions d'artisan
     passent de quelques cuivres à plusieurs pièces d'argent d'un jour à l'autre : +149 700 % en tête de liste le 01/12).
     Ces lignes restent dans les listes et dans les comptes, vont en fin de liste au tri par variation et affichent
     « prix instable » au lieu d'un pourcentage. Les tuiles sont des médianes : elles n'en dépendent pas. L'aide
     tension_bilan cite le seuil en clair, et verifier_collecte.py le relit ici pour refaire le compte. */
  const TN_INSTABLE = 5;
  const instableTn = (o, a, b) => { const m = o.mv7; return nb(m) && m > 0 && [a, b].some((p) => nb(p) && p > 0 && (p < m / TN_INSTABLE || p > m * TN_INSTABLE)); };
  const celluleInstable = (a, b, m) => `<span class="var nd" title="${esc(`Médiane vendue passée de ${prixTexte(Math.round(a))} à ${prixTexte(Math.round(b))}, pour ${prixTexte(m)} sur 7 jours : ce prix n'a pas de niveau, la variation ne se lit pas`)}">prix instable</span>`;
  const NIVEAUX_TN = [["3", "3 sur 4 au moins"], ["4", "4 sur 4"], ["forte", "fortes seules"], ["2", "2 sur 4 aussi"]];
  const TRIS_TN = { tend: [["tension", "Tension"], ["valeur", "Or échangé"], ["vendus", "Volume"], ["couv", "Couverture"], ["ecoul", "Écoulement"], ["pl", "Plancher sur médiane"], ["nom", "Nom"]],
    deja: [["var", "Hausse de la veille"], ["valeur", "Or échangé"], ["vendus", "Volume"], ["nom", "Nom"]],
    bilan: [["var", "Variation du lendemain"], ["tension", "Tension de la veille"], ["nom", "Nom"]] };
  const pctSigne = (t) => (t > 0.005 ? "+" : t < -0.005 ? "-" : "") + fmtN(Math.abs(100 * t)) + NBSP + "%";
  const pillTn = (x) => `<span class="tn-pill${x.deja ? " deja" : x.forte || x.score === 4 ? " fort" : x.score === 3 ? " moyen" : ""}">${x.score}/4${x.deja ? ", déjà en hausse" : x.forte ? ", forte" : ""}</span>`;
  function condsTn(x, S) {
    const c = (ok, lib, val, titre) => `<span class="tn-c ${ok ? "oui" : "non"}" title="${esc(titre)}"><span aria-hidden="true">${ok ? "✓" : "✗"}</span><span class="pp">${lib}</span> <b>${val}</b></span>`;
    return `<div class="tn-conds">${c(x.couv < S.couv_max, "couverture", `${fmtN(x.couv, 2)}${NBSP}j`, `Couverture : stock de fin de journée rapporté aux ventes du jour, sous ${fmtN(S.couv_max, 2)} jour`)}${c(nb(x.ecoul) && x.ecoul >= S.ecoul_min, "écoulement", pctTxt(x.ecoul), `Écoulement : vendus pour 100 déposés, ${fmtN(100 * S.ecoul_min)} % au moins`)}${c(nb(x.dstock) && x.dstock < S.dstock_max, "stock de fin", nb(x.dstock) ? `${fmtN(100 * x.dstock)}${NBSP}% de la veille` : VIDE, `Stock de fin de journée, sous ${fmtN(100 * S.dstock_max)} % de celui de la veille`)}${c(x.pl_med >= S.pl_med_min, "plancher", `×${NBSP}${fmtN(x.pl_med, 2)}`, `Plancher du jour rapporté à la médiane vendue, ${fmtN(S.pl_med_min, 2)} fois au moins (règle forte à ${fmtN(S.pl_med_fort, 2)})`)}</div>`;
  }
  const colsTn = (vu) => vu === "bilan" ? [{ t: "Objet", tri: "nom" }, { t: "Tension de la veille", num: true, tri: "tension", aide: "tension" }, { t: "Prix vendu, la veille puis le lendemain" }, { t: "Variation du lendemain", num: true, tri: "var", aide: "tension_bilan" }, { t: "Vendus le lendemain", num: true }]
    : vu === "deja" ? [{ t: "Objet", tri: "nom" }, { t: "Hausse de la veille", num: true, tri: "var" }, { t: "Les quatre conditions", aide: "tension" }, { t: "Vendus ce jour-là", num: true, tri: "vendus" }, { t: "Prix vendu et moins cher en vente", num: true }]
    : [{ t: "Objet", tri: "nom" }, { t: "Tension", num: true, tri: "tension", aide: "tension" }, { t: "Les quatre conditions" }, { t: "Vendus ce jour-là", num: true, tri: "vendus" }, { t: "Prix vendu et moins cher en vente", num: true }];
  function ligneTn(x, vu, S) {
    const o = x.o, tete = `<td class="c-objet"><div class="obj">${boutonEpingle(o)}${blocNom(o, sousNom(o))}</div></td>`, lien = ` data-lien="#/objet/${o.id}"`;
    if (vu === "bilan") return `<tr${lien}>${tete}<td class="c-tete num">${pillTn(x)}</td><td class="c-a">${pieces(x.med_vendu)} <span class="nd">→</span> ${nb(x.med_lendemain) ? pieces(x.med_lendemain) : '<span class="nd">pas de vente</span>'}</td><td class="c-b num" data-m="lendemain">${x.instable ? celluleInstable(x.med_vendu, x.med_lendemain, x.o.mv7) : variation(x.var, null, "Médiane vendue du lendemain contre celle de la veille")}</td><td class="c-c num" data-m="vendus le lendemain">${fmtN(x.vendus_lendemain)}</td></tr>`;
    const vend = `<td class="c-b num" data-m="vendus">${fmtN(x.vendus)}<span class="sec">${montant(x.valeur)} ce jour-là</span></td>`;
    const prix = `<td class="c-c num" data-m="prix vendu">${pieces(x.med_vendu)}<span class="sec">moins cher en vente ${pieces(x.plancher)}</span></td>`;
    if (vu === "deja") return `<tr${lien}>${tete}<td class="c-tete num">${x.instable ? celluleInstable(x.ref, x.med_vendu, x.o.mv7) : variation(x.var_veille, null, "Médiane vendue du jour contre celle de la veille")}</td><td class="c-a">${condsTn(x, S)}</td>${vend}${prix}</tr>`;
    return `<tr${lien}>${tete}<td class="c-tete num">${pillTn(x)}</td><td class="c-a">${condsTn(x, S)}</td>${vend}${prix}</tr>`;
  }
  async function vueTension(p, vivant) {
    const vue = $("#vue");
    titre("Ce qui va monter");
    vue.innerHTML = '<div class="titre-page"><h1>Ce qui va monter</h1></div><p class="attente">Chargement…</p>';
    const doc = await chargerFacultatif("data/tension.json");
    if (!vivant()) return;
    if (!doc || !doc.jour) { vue.innerHTML = `<div class="titre-page"><h1>Ce qui va monter</h1>${aide("tension")}</div><p class="attente">La tension du marché n'est pas encore produite par la chaîne.</p>`; return; }
    const S = Object.assign({ couv_max: 0.3, ecoul_min: 0.5, dstock_max: 0.7, pl_med_min: 1.02, pl_med_fort: 1.1, deja_min: 0.05 }, doc.seuils || {});
    const lire = (cols, ls) => tab(cols, ls).map((r) => ({ ...r, forte: !!r.forte, deja: !!r.deja, o: D.parId.get(r.id) })).filter((x) => x.o);
    const L = lire(doc.colonnes, doc.lignes), B = lire((doc.bilan || {}).colonnes, (doc.bilan || {}).lignes);
    L.forEach((x) => { x.ref = nb(x.var_veille) && x.var_veille > -1 ? x.med_vendu / (1 + x.var_veille) : null; x.instable = x.deja && nb(x.ref) && instableTn(x.o, x.ref, x.med_vendu); });
    B.forEach((x) => { x.instable = nb(x.med_lendemain) && instableTn(x.o, x.med_vendu, x.med_lendemain); });
    const vu = VUES_TN.some(([k]) => k === p.get("vue")) ? p.get("vue") : "tend";
    const niveau = NIVEAUX_TN.some(([k]) => k === p.get("niveau")) ? p.get("niveau") : "3";
    const classe = p.get("classe") || "", sc = p.get("sc") || "", soutenuSeul = p.get("soutenu") === "1";
    const TR = TRIS_TN[vu], tri = TR.some(([k]) => k === p.get("tri")) ? p.get("tri") : TR[0][0];
    const alerte = (x) => x.score >= 3 && !x.deja;
    const tendus = L.filter(alerte), partis = L.filter((x) => x.deja), alertesV = B.filter(alerte);
    const stats = (xs) => { const v = xs.map((x) => x.var).filter(nb); if (!v.length) return null; const s = [...v].sort((a, b) => a - b);
      return { n: v.length, med: s[Math.floor(s.length / 2)], up: v.filter((t) => t > 0.05).length / v.length, down: v.filter((t) => t < -0.05).length / v.length }; };
    const sA = stats(alertesV), sB = stats(B), sF = stats(alertesV.filter((x) => x.forte));
    const gros = (s) => s ? `<span class="${s.med > 0.005 ? "plus-t" : s.med < -0.005 ? "moins-t" : ""}">${pctSigne(s.med)}</span>` : `<span class="nd">${VIDE}</span>`;
    const resume = (s) => s ? `${pctSigne(s.med)} en médiane, ${fmtN(100 * s.up)}${NBSP}% de hausses et ${fmtN(100 * s.down)}${NBSP}% de baisses de plus de 5${NBSP}%` : "";
    const tuile = (l, v, d) => `<div class="cle-t"><div class="l">${l}</div><div class="v">${v}</div><div class="d"><span>${d}</span></div></div>`;
    const jour = esc(dateFr(doc.jour)), veille = doc.veille ? esc(dateFr(doc.veille)) : "";
    const rangTn = (x) => x.deja ? -1 : x.score + (x.forte ? 0.5 : 0);
    const parNom = (a, b) => a.o.nom.localeCompare(b.o.nom, "fr"), parVal = (a, b) => (b.valeur || 0) - (a.valeur || 0);
    const cmp = { tension: (a, b) => (rangTn(b) - rangTn(a)) || parVal(a, b), valeur: parVal, vendus: (a, b) => (b.vendus - a.vendus) || parVal(a, b),
      couv: (a, b) => (a.couv - b.couv) || parVal(a, b), ecoul: (a, b) => ((b.ecoul ?? -1) - (a.ecoul ?? -1)) || parVal(a, b), pl: (a, b) => (b.pl_med - a.pl_med) || parVal(a, b),
      nom: parNom, var: (a, b) => ((a.instable ? 1 : 0) - (b.instable ? 1 : 0)) || ((b.var ?? b.var_veille ?? -Infinity) - (a.var ?? a.var_veille ?? -Infinity)) || parVal(a, b) }[tri] || parNom;
    const gardeN = (x) => niveau === "4" ? x.score === 4 : niveau === "forte" ? x.forte : niveau === "2" ? x.score >= 2 : x.score >= 3;
    const base = vu === "tend" ? L.filter((x) => !x.deja && gardeN(x)) : vu === "deja" ? partis : alertesV;
    const nInst = (xs) => { const n = xs.filter((x) => x.instable).length; return n ? ` ${fmtN(n)} objet${n > 1 ? "s" : ""} au prix instable (une médiane vendue à plus de ${TN_INSTABLE} fois de celle des 7 jours, au-dessus ou en dessous) ${n > 1 ? "sont rangés" : "est rangé"} en fin de liste, sans pourcentage : leur variation ne se lit pas.` : ""; };
    const lectures = {
      tend: `Les objets dont le stock fond, dont l'écoulement tient et dont le plancher décolle, lus sur ${jour}, la dernière journée complète. Mesuré sur 22 jours : le lendemain d'un 4 sur 4, la médiane vendue monte de 17 % en médiane (72 % de hausses de plus de 5 %), de 23 % après un signal fort. Une tendance, pas une certitude : un signal fort sur six baisse quand même.`,
      deja: `Les objets dont la médiane vendue de ${jour} dépasse celle de la veille de plus de ${fmtN(100 * S.deja_min)} %. Après un saut, le prix retombe plus souvent qu'il ne monte (après +20 %, -20 % le lendemain et 74 % de baisses) : c'est le moment de vendre ce qu'on en a, pas d'en acheter.${nInst(partis)}`,
      bilan: veille ? `Les objets qui étaient en tension ${veille} (trois conditions au moins, pas déjà en hausse), et ce que leur médiane vendue a fait le lendemain, ${jour}. La règle se juge ici jour après jour, contre les objets notés quelconques.${sF ? ` Les signaux forts de la veille (${fmtN(sF.n)} objets) : ${resume(sF)}.` : ""}${sA ? ` Toutes les alertes (${fmtN(sA.n)}) : ${resume(sA)}.` : ""}${sB ? ` Les objets quelconques (${fmtN(sB.n)}) : ${resume(sB)}.` : ""}${nInst(alertesV)}` : "Pas de veille complète : le bilan n'est pas calculable." };
    const vides = { tend: "Aucun objet ne se tend à ce niveau.", deja: "Aucun objet n'a sauté ce jour-là.", bilan: "Aucune alerte la veille." };
    /* Le geste en une phrase (05/12/2026) ; les filtres et la méthode sont repliés dessous, la liste vient tout de suite. */
    const gestes = { tend: "<b>Hausse probable demain.</b> Vous en avez : attendez demain pour vendre. Il vous en faut : achetez aujourd'hui.",
      deja: "<b>Déjà monté.</b> Vendez ce que vous en avez. N'achetez pas : après un saut, le prix retombe le plus souvent.",
      bilan: "<b>Ce que les alertes d'hier ont donné.</b> La règle se juge ici, jour après jour." };
    const nFiltres = [classe, soutenuSeul, vu === "tend" && niveau !== "3", tri !== TR[0][0]].filter(Boolean).length;
    vue.innerHTML = `
      <div class="titre-page"><h1>Ce qui va monter</h1>${aide("tension")}<p class="sous">${fmtN(L.length)} objets notés sur ${jour}, la dernière journée complète</p></div>
      <div class="puces serre tn-vues" role="group" aria-label="Liste">${VUES_TN.map(([k, v]) => `<button type="button" class="puce" data-tvue="${k}" aria-pressed="${k === vu}">${v} <span class="puce-n">${fmtN(k === "tend" ? tendus.length : k === "deja" ? partis.length : alertesV.length)}</span></button>`).join("")}</div>
      <p class="geste">${gestes[vu]}</p>
      ${pli("tn-filtres", `<b>Filtrer et trier</b>${nFiltres ? `<span class="pli-n">${fmtN(nFiltres)}</span>` : ""}<span class="compte" id="t-compte" role="status"></span>`, `
        ${vu === "tend" ? `<div class="puces serre" role="group" aria-label="Niveau de tension"><span class="puces-l">Niveau</span>${NIVEAUX_TN.map(([k, v]) => `<button type="button" class="puce" data-tniv="${k}" aria-pressed="${k === niveau}">${v}</button>`).join("")}</div>` : ""}
        <div class="barre">
        <label class="champ"><span>Classe</span><select id="t-classe">${optionsClasse(classe, sc)}</select></label>
        <label class="champ"><span>Tri</span><select id="t-tri">${TR.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="t-q" value="${esc(p.get("q") || "")}" placeholder="nom français ou anglais"></label>
        <span class="coche-groupe"><label class="coche"><input type="checkbox" id="t-soutenu"${soutenuSeul ? " checked" : ""}> Ventes soutenues</label>${aide("soutenu")}</span>
        </div>`, !!p.get("q"))}
      ${pli("tn-lire", "<b>Comment lire cette liste</b><span>la règle, et ce que valaient les alertes d'hier</span>", `
        <p class="tn-intro">La demande se lit dans le stock qui fond, avant que le prix ne bouge. Quatre conditions par objet et par jour : couverture sous ${fmtN(S.couv_max, 2)}${NBSP}jour (ce qui reste en vente en fin de journée, rapporté aux ventes du jour), écoulement d'au moins ${fmtN(100 * S.ecoul_min)}${NBSP}%, stock de fin de journée sous ${fmtN(100 * S.dstock_max)}${NBSP}% de celui de la veille, plancher au-dessus de la médiane vendue. Forte quand l'écoulement tient et que le plancher dépasse la médiane de ${fmtN(100 * (S.pl_med_fort - 1))}${NBSP}%.</p>
        <div class="tuiles">
        ${tuile(`Se tendent ${aide("tension")}`, fmtN(tendus.length), `${fmtN(tendus.filter((x) => x.score === 4).length)} à 4 sur 4, ${fmtN(tendus.filter((x) => x.forte).length)} en règle forte`)}
        ${tuile("Déjà partis", fmtN(partis.length), `médiane de ${esc(dateFr(doc.jour, true))} à plus de ${fmtN(100 * S.deja_min)}${NBSP}% au-dessus de la veille`)}
        ${tuile(`Les alertes d'hier ${aide("tension_bilan")}`, gros(sA), sA ? `${fmtN(sA.n)} objets en tension ${veille} : ${fmtN(100 * sA.up)}${NBSP}% de hausses de plus de 5${NBSP}% le lendemain` : "pas de veille complète")}
        ${tuile("Un objet quelconque, hier", gros(sB), sB ? `${fmtN(sB.n)} objets notés ${veille} : ${fmtN(100 * sB.up)}${NBSP}% de hausses, ${fmtN(100 * sB.down)}${NBSP}% de baisses` : "pas de veille complète")}
      </div>
        <p class="tn-lecture">${lectures[vu]}</p>`)}
      <div class="liste-cadre"><table class="liste tn">${entetes(colsTn(vu), tri)}<tbody id="t-corps"></tbody></table></div>
      <div class="centre" id="t-plus"></div>`;
    vue.querySelectorAll("[data-tvue]").forEach((b) => b.addEventListener("click", () => majHash({ vue: b.dataset.tvue === "tend" ? "" : b.dataset.tvue, tri: "" })));
    vue.querySelectorAll("[data-tniv]").forEach((b) => b.addEventListener("click", () => majHash({ niveau: b.dataset.tniv === "3" ? "" : b.dataset.tniv })));
    $("#t-classe").addEventListener("change", (e) => { const [c, s] = e.target.value.split("|"); majHash({ classe: c, sc: s }); });
    $("#t-tri").addEventListener("change", (e) => majHash({ tri: e.target.value === TR[0][0] ? "" : e.target.value }));
    $("#t-soutenu").addEventListener("change", (e) => majHash({ soutenu: e.target.checked ? "1" : "" }));
    D.surTri = (t) => majHash({ tri: t === TR[0][0] ? "" : t });
    let filtre = p.get("q") || "", limite = 200;
    const rendre = () => {
      const fq = norm(filtre.trim());
      let sel = base.filter((x) => (!classe || x.o.classe === classe) && (!sc || x.o.sc === sc) && (!soutenuSeul || soutenu(x.o)) && (!fq || x.o.k.includes(fq)));
      sel.sort(cmp);
      const total = sel.length; sel = sel.slice(0, limite);
      $("#t-corps").innerHTML = sel.map((x) => ligneTn(x, vu, S)).join("") || ligneRien(vides[vu]);
      $("#t-compte").textContent = total > limite ? `${fmtN(limite)} affichés sur ${fmtN(total)} objets` : `${fmtN(total)} objet${total > 1 ? "s" : ""}`;
      $("#t-plus").innerHTML = total > limite ? `<button type="button" class="bouton" id="t-encore">Afficher la suite (${fmtN(total - limite)} de plus)</button>` : "";
      const b = $("#t-encore"); if (b) b.addEventListener("click", () => { limite += 200; rendre(); });
      majEpingles();
    };
    rendre();
    $("#t-q").addEventListener("input", (e) => { filtre = e.target.value; limite = 200; noterParam("q", filtre.trim()); rendre(); });
  }

  // ------------------------------------------------------------------- classement
  const TRIS = [["valeur", "Or échangé"], ["vendus", "Volume"], ["med", "Prix"], ["hausse", "Hausse"], ["baisse", "Baisse"], ["taux", "Part vendue"], ["stock", "Peu de stock"], ["tension", "Tension"], ["dep", "Unités déposées"], ["pl", "Plancher"], ["nom", "Nom"]];
  const ALIAS_TRI = { or: "valeur", prix: "med", ecoulement: "taux", volume: "vendus" };
  function optionsClasse(classe, sc) {
    let h = '<option value="|">Toutes</option>';
    for (const [c, scs] of Object.entries(D.meta.classes || {})) {
      const ss = (scs || []).filter((s) => s && s !== c), sel = (s) => (c === classe && s === sc ? " selected" : "");
      h += ss.length ? `<optgroup label="${esc(c)}"><option value="${esc(c)}|"${sel("")}>${esc(c)}, tout</option>${ss.map((s) => `<option value="${esc(c)}|${esc(s)}"${sel(s)}>${esc(s)}</option>`).join("")}</optgroup>`
        : `<option value="${esc(c)}|"${c === classe ? " selected" : ""}>${esc(c)}</option>`;
    }
    return h;
  }
  async function vueClassement(p, vivant) {
    const vue = $("#vue"), periodes = D.meta.periodes || [];
    titre("Ce qui se vend");
    let cle = p.get("periode") || "g-7";
    if (!periodes.some((x) => x.cle === cle)) cle = (periodes.find((x) => x.cle === "g-7") || periodes[periodes.length - 1] || {}).cle;
    const per = periodes.find((x) => x.cle === cle);
    if (!per) { vue.innerHTML = '<div class="titre-page"><h1>Ce qui se vend</h1></div><p class="attente">Aucune période disponible.</p>'; return; }
    const classe = p.get("classe") || "", sc = p.get("sc") || "", soutenuSeul = p.get("soutenu") === "1";
    const fb = bisFiltre(p.get("bis")), TRISB = D.bis ? [...TRIS, ["bis", "Rang au niveau 60"]] : TRIS;
    let tri = p.get("tri") || "valeur"; tri = ALIAS_TRI[tri] || tri; if (!TRISB.some(([k]) => k === tri)) tri = "valeur";
    const jours = periodes.filter((x) => x.type === "jour").slice(-14).reverse(), semaines = periodes.filter((x) => x.type === "semaine").slice(-12).reverse();
    const opt = (x) => `<option value="${esc(x.cle)}"${x.cle === cle ? " selected" : ""}>${esc(x.libelle)}</option>`;
    vue.innerHTML = `
      <div class="titre-page"><h1>Ce qui se vend</h1>${aide("ventes")}<p class="sous">${esc(per.libelle)} : ${fmtN(per.jours)} jour${per.jours > 1 ? "s" : ""}, ${heuresTxt(per.heures)} couvertes${per.complet ? "" : ", période incomplète"}</p></div>
      <div class="barre">
        <label class="champ"><span>Période</span><select id="f-periode">
          <optgroup label="Fenêtres">${periodes.filter((x) => x.type === "glissant").map(opt).join("")}</optgroup>
          <optgroup label="Jours">${jours.map(opt).join("")}</optgroup>
          <optgroup label="Semaines">${semaines.map(opt).join("")}</optgroup></select></label>
        <label class="champ"><span>Autre jour</span><input type="date" id="f-jour" min="${esc(D.meta.premier_jour)}" max="${esc(D.meta.dernier_jour)}" value="${per.type === "jour" ? esc(per.debut) : ""}"></label>
        <label class="champ"><span>Classe</span><select id="f-classe">${optionsClasse(classe, sc)}</select></label>
        ${D.bis ? `<label class="champ"><span>Rang au niveau 60</span><select id="f-bis">${optionsBis(fb)}</select></label>` : ""}
        <label class="champ"><span>Tri</span><select id="f-tri">${TRISB.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="f-q" value="${esc(p.get("q") || "")}" placeholder="nom français ou anglais"></label>
        <span class="coche-groupe"><label class="coche"><input type="checkbox" id="f-soutenu"${soutenuSeul ? " checked" : ""}> Ventes soutenues</label>${aide("soutenu")}</span>
        <span class="compte" id="c-compte" role="status"></span>
      </div>
      <div class="liste-cadre"><table class="liste">${entetes(COLS_OBJETS(), tri)}<tbody id="c-corps"><tr><td colspan="5" class="rien">Chargement de la période…</td></tr></tbody></table></div>
      <div class="centre" id="c-plus"></div>`;
    $("#f-periode").addEventListener("change", (e) => majHash({ periode: e.target.value }));
    $("#f-jour").addEventListener("change", (e) => { if (e.target.value && periodes.some((x) => x.cle === "j-" + e.target.value)) majHash({ periode: "j-" + e.target.value }); });
    $("#f-classe").addEventListener("change", (e) => { const [c, s] = e.target.value.split("|"); majHash({ classe: c, sc: s }); });
    $("#f-tri").addEventListener("change", (e) => majHash({ tri: e.target.value }));
    $("#f-soutenu").addEventListener("change", (e) => majHash({ soutenu: e.target.checked ? "1" : "" }));
    if ($("#f-bis")) $("#f-bis").addEventListener("change", (e) => majHash({ bis: e.target.value }));
    D.surTri = (t) => majHash({ tri: t === "hausse" && tri === "hausse" ? "baisse" : t });
    let filtre = p.get("q") || "", limite = 300;
    const doc = await charger(`data/periodes/${cle}.json`);
    if (!vivant()) return;
    const jp = per.heures / 24 || 1;
    const lignes = tab(doc.colonnes, doc.lignes).map((r) => ({ o: D.parId.get(r.id), vendus: r.vendus || 0, valeur: r.valeur || 0, med: r.med_vendu ?? null, pl: r.plancher ?? null, vus: r.jours_vus, dep: r.deposes || 0, taux: r.taux ?? null })).filter((x) => x.o);
    const inf = Infinity, vv = (x) => variationDe(x.o), tn = (o) => nb(o.tn) ? (o.tdeja ? -1 : o.tn + (o.tforte ? .5 : 0)) : -2;
    const cmp = { valeur: (a, b) => b.valeur - a.valeur, vendus: (a, b) => b.vendus - a.vendus, dep: (a, b) => b.dep - a.dep,
      taux: (a, b) => ((b.taux ?? -1) - (a.taux ?? -1)) || (b.vendus - a.vendus), med: (a, b) => (b.med || 0) - (a.med || 0), pl: (a, b) => (b.pl || 0) - (a.pl || 0),
      nom: (a, b) => a.o.nom.localeCompare(b.o.nom, "fr"),
      hausse: (a, b) => ((vv(b) ?? -inf) - (vv(a) ?? -inf)) || (b.valeur - a.valeur), baisse: (a, b) => ((vv(a) ?? inf) - (vv(b) ?? inf)) || (b.valeur - a.valeur),
      stock: (a, b) => ((hsUtile(a.o) ?? inf) - (hsUtile(b.o) ?? inf)) || (b.valeur - a.valeur),
      tension: (a, b) => (tn(b.o) - tn(a.o)) || (b.valeur - a.valeur),
      bis: (a, b) => (bisRang(a.o.id, fb) - bisRang(b.o.id, fb)) || (b.valeur - a.valeur) }[tri];
    const rendre = () => {
      const fq = norm(filtre.trim());
      let sel = lignes.filter((x) => (!classe || x.o.classe === classe) && (!sc || x.o.sc === sc) && (!soutenuSeul || soutenu(x.o)) && (!fb || bisDe(x.o.id, fb).length) && (!fq || x.o.k.includes(fq)));
      sel.sort(cmp);
      const total = sel.length; sel = sel.slice(0, limite);
      $("#c-corps").innerHTML = sel.map((x) => {
        const extra = tri === "pl" ? ["plancher", pieces(x.pl)] : tri === "dep" ? ["déposés", `${fmtQ(x.dep / jp)}${NBSP}/j`] : tri === "stock" ? ["stock", heuresTxt(hsUtile(x.o))] : tri === "tension" ? ["tension", tensionTxt(x.o)] : null;
        return ligneObjet({ o: x.o, bis: fb, med: x.med, pl: x.pl, vj: x.vendus / jp, valj: x.valeur / jp, taux: x.taux, depj: x.dep / jp,
          infos: `${classeTexte(x.o) || "classe inconnue"} · ${fmtN(x.vendus)} vendus et ${fmtN(x.dep)} déposés sur la période · ${prixTexte(x.valeur)} · vu ${fmtN(x.vus)} jour${x.vus > 1 ? "s" : ""} sur ${fmtN(per.jours)}` },
          extra, tri === "stock" ? `<span class="sec">${heuresTxt(hsUtile(x.o))} de stock</span>` : null);
      }).join("") || ligneRien("Aucun objet vendu ne correspond.");
      $("#c-compte").textContent = total > limite ? `${fmtN(limite)} affichés sur ${fmtN(total)} objets` : `${fmtN(total)} objet${total > 1 ? "s" : ""}`;
      $("#c-plus").innerHTML = total > limite ? `<button type="button" class="bouton" id="c-encore">Afficher la suite (${fmtN(total - limite)} de plus)</button>` : "";
      const b = $("#c-encore"); if (b) b.addEventListener("click", () => { limite += 300; rendre(); });
      majEpingles();
    };
    rendre();
    $("#f-q").addEventListener("input", (e) => { filtre = e.target.value; limite = 300; noterParam("q", filtre.trim()); rendre(); });
  }

  // ------------------------------------------------------------------------ fiche
  const VERDICTS = ["Oui, vite", "Oui, lentement", "Mal"];
  const ICONES_V = ['<path d="M8 14.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    '<path d="M14 8v6.5l4 2.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    '<path d="M9.5 9.5l9 9M18.5 9.5l-9 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'];
  /* 25/11/2026 (le Chaperon terrestre en soie, « Oui, vite » à deux fois sa médiane vendue) : le délai au prix
     conseillé, borné par l'écoulement des 7 jours ; rien de vendu à ce prix ou plus en 7 jours, « Mal ». */
  function verdictDe(o, conseil) {
    const vj = o.vj || 0;
    if (vj < 1) return 2;
    if (conseil && conseil.ventes_j_prix === 0) return 2;
    if (conseil && nb(conseil.delai_h)) {
      const parDelai = conseil.delai_h <= 4 ? 0 : conseil.delai_h <= 24 ? 1 : 2;
      const borne = nb(o.taux) ? (o.taux < 0.15 ? 2 : o.taux < 0.4 ? 1 : 0) : 0;
      return Math.max(parDelai, borne);
    }
    if (nb(o.taux) && o.taux < 0.15) return 2;
    return vj >= 24 && nb(o.taux) && o.taux >= 0.4 ? 0 : 1;
  }
  /* Ce que la fiche d'un objet sait du dernier relevé : le moins cher en vente et les unités en vente, lus dans sa
     profondeur ; vides sans profondeur (rien en vente au dernier relevé, ou fiche sans compléments). */
  const instantDe = (doc) => { const pr = doc && doc.profondeur, nv = pr && Array.isArray(pr.niveaux) ? pr.niveaux : [];
    return { pl: nv.length && Array.isArray(nv[0]) && nb(nv[0][0]) ? nv[0][0] : null, st: pr && nb(pr.total) ? pr.total : null }; };
  /* Les preuves du verdict « Se vend-il ? », communes à la fiche d'un objet et à la page d'une recette. « En vente » et
     « le moins cher en vente » se lisent au dernier relevé, dans la profondeur de la fiche (09/12/2026 : ils affichaient
     le stock et le plancher de la journée, médianes des relevés du jour, sans le dire) ; sans profondeur, ce sont ceux
     de la journée, et la ligne le dit. */
  const preuvesVente = (o, doc) => [`<b>${fmtQ(o.vj)}</b> vendus par jour`, nb(instantDe(doc).st) ? `<b>${fmtN(instantDe(doc).st)}</b> en vente` : nb(o.st) ? `<b>${fmtN(o.st)}</b> en vente (médiane du jour)` : null, nb(o.taux) ? (o.taux > 1 ? `il s'en vend plus qu'il ne s'en poste (<b>${pctTxt(o.taux)}</b>)` : `<b>${pctTxt(o.taux)}</b> de ce qui est posté se vend`) : null, hsUtile(o) != null ? `<b>${heuresTxt(o.hs)}</b> de stock` : null,
    nb(o.mv7) ? `prix vendu ${pieces(o.mv7)} sur 7 jours` : null, nb(instantDe(doc).pl) ? `le moins cher en vente ${pieces(instantDe(doc).pl)}` : nb(o.pl) ? `plancher du jour ${pieces(o.pl)}` : null].filter(Boolean);
  /* « Se vend-il ? » sur la page d'une recette (06/12/2026, remarque d'Emmanuel : « on ne voit plus l'information "se vend
     bien ou pas ?" ») : le verdict du produit, celui de sa fiche (verdictDe, avec le conseil de la chaîne quand il
     existe), les mêmes preuves, ce qui se dépose par jour, le prix conseillé et son délai, et le lien vers la fiche. */
  function blocSeVend(o, doc) {
    const c = doc && doc.conseil && nb(doc.conseil.prix) ? doc.conseil : null, niveau = verdictDe(o, c);
    const delai = !c ? null : c.ventes_j_prix === 0 ? "aucune vente à ce prix en 7 jours" : delaiTxt(c.delai_h);
    const preuves = [...preuvesVente(o, doc), nb(o.dep) ? `<b>${fmtQ(o.dep)}</b> déposés par jour` : null,
      c ? `prix conseillé pour poster ${pieces(c.prix)}${delai ? `, délai de vente attendu : ${delai}` : ""}` : null].filter(Boolean);
    return `<section class="verdict seul rec" aria-label="Le produit se vend-il ?">
        <div class="v-g"><div class="v-q">Se vend-il ? ${aide("verdict")}</div>
          <div class="v-rep n${niveau}"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".7"/>${ICONES_V[niveau]}</svg>${VERDICTS[niveau]}</div>
          <ol class="v-echelle" aria-label="Échelle du verdict">${VERDICTS.map((v, i) => `<li class="${i === niveau ? `actif n${i}` : ""}"${i === niveau ? ' aria-current="true"' : ""}>${v}</li>`).join("")}</ol>
          <ul class="v-preuve">${preuves.map((x) => `<li>${x}</li>`).join("")}</ul>
          <p class="v-note">Le verdict est celui de la fiche du produit : <a href="#/objet/${o.id}">${esc(o.nom)}</a>.</p></div>
      </section>`;
  }
  function delaiTxt(hh) {
    if (!nb(hh)) return null;
    if (hh < 1) return "moins d'1 h";
    if (hh < 48) return `environ ${fmtN(hh, hh < 10 ? 1 : 0)}${NBSP}h`;
    return `environ ${fmtN(hh / 24)}${NBSP}j`;
  }
  function lireFourchette(f) {
    const m = new Map();
    if (!f || !Array.isArray(f.jours) || !Array.isArray(f.colonnes)) return m;
    for (const r of tab(f.colonnes, f.jours)) if (r.jour && nb(r.surs)) m.set(r.jour, { surs: r.surs || 0, probables: r.probables || 0, possibles: r.possibles || 0, exclus: nb(r.exclus) ? r.exclus : null });
    return m;
  }
  const enteteObjet = (o) => `<a class="retour" href="#/classement">← Ce qui se vend</a><div class="o-tete"><h1 class="${qcl(o.qual)}">${esc(o.nom)}</h1>${boutonEpingle(o, true)}</div>`;
  async function vueObjet(id, p, vivant) {
    const vue = $("#vue"), o = D.parId.get(id);
    if (!o) { titre("Objet inconnu"); vue.innerHTML = `<a class="retour" href="#/classement">← Ce qui se vend</a><div class="titre-page"><h1>Objet ${Number.isFinite(id) ? esc(id) : "inconnu"}</h1></div><p class="attente">Cet objet n'a pas été vu à l'hôtel des ventes depuis le début de la collecte.</p>`; return; }
    titre(o.nom);
    const FEN = [["7", "7 j"], ["14", "14 j"], ["30", "30 j"], ["90", "90 j"], ["tout", "Tout"]];
    const fenetre = FEN.some(([k]) => k === p.get("fenetre")) ? p.get("fenetre") : "30";
    vue.innerHTML = enteteObjet(o) + '<p class="attente">Chargement de la fiche…</p>';
    majEpingles();
    const doc = await charger(`data/objets/${id}.json`);
    if (!vivant()) return;
    const lj = tab(doc.colonnes, doc.jours), parJour = new Map(lj.map((l) => [l.jour, l])), four = lireFourchette(doc.fourchette);
    const premier = lj.length ? lj[0].jour : null, tous = D.meta.journees.map((j) => j.jour).filter((j) => !premier || j >= premier);
    const jours = joursFenetre(fenetre).filter((j) => !premier || j >= premier), serie = jours.map((j) => parJour.get(j) || null);
    /* ventes d'un jour : la fourchette quand elle existe (valeur centrale = sûres + probables), sinon le chiffre habituel */
    const ventes = (l) => { const f = l && four.get(l.jour); return f ? { v: f.surs + f.probables, lo: f.surs, hi: f.surs + f.probables + f.possibles, f } : { v: l ? (l.vendus || 0) : 0, f: null }; };
    const ventesTxt = (l) => { const x = ventes(l); return x.f && x.hi > x.lo ? `de ${fmtN(x.lo)} à ${fmtN(x.hi)}` : fmtN(x.v); };
    const f7 = new Set(D.meta.fenetre_jours || []);
    let v7 = 0, ex7 = 0, val7 = 0, dep7 = 0;
    for (const l of lj) if (f7.has(l.jour)) { v7 += l.vendus || 0; ex7 += l.expires || 0; val7 += l.valeur || 0; dep7 += l.deposes || 0; }
    const dl = lj[lj.length - 1] || {}, stockFin = dl.stock_fin != null ? dl.stock_fin : dl.stock;
    const c = doc.conseil && nb(doc.conseil.prix) ? doc.conseil : null, niveau = verdictDe(o, c);
    const heuresOk = Array.isArray(doc.heures) && doc.heures.length ? doc.heures.filter(nb) : null, heuresLib = heuresOk ? heuresOk.map((x) => `${x}${NBSP}h`).join(", ") : null;
    /* Camp des recettes : l'objet est lui-même un plan réservé, ou une recette qui le fabrique l'est. */
    const fab = doc.fabrique_par || [], campsDoc = doc.camps || {}, pcamp = doc.plan_camp || null;
    const AP = fab.length || pcamp ? await chargerFacultatif("data/apprendre.json") : null;
    if (!vivant()) return;
    /* L'objet est lui-même un plan : où le trouver, hors de cet hôtel des ventes. */
    const ouPlan = pcamp && AP ? cheminsPlan(id, AP, { ici: false, max: 6 }) : [];
    const blocPlan = blocApprendre(ouPlan, `Où trouver ${LE_PLAN[motPlan(null, pcamp && pcamp.nom)].replace(/^l[ea] /, "ce ").replace("ce formule", "cette formule")}, hors de cet hôtel des ventes`);
    /* L'objet se fabrique : comment apprendre chaque recette qui le donne, en haut de la fiche (forme courte, le détail
       est sur la page de la recette). */
    const lignesFab = AP ? fab.flatMap((r) => { const cc = cheminsRecette(r[0], AP, r[1], r[3], { court: true });
      return cc.length ? [{ tete: true, t: metierFr(r[1]), h: `<a href="#/recette/${r[0]}">${esc(r[2] || "recette " + r[0])}</a>${r[3] > 1 ? `, niveau ${fmtN(r[3])}` : ""}` }, ...cc] : []; }) : [];
    const blocFab = plierAppr("o-fab", blocApprendre(lignesFab, fab.length > 1 ? "Comment apprendre à le fabriquer : une recette suffit" : "Comment apprendre à le fabriquer"));
    /* L'objet se fabrique : ce que coûte une fabrication et ce qu'elle laisse (demande d'Emmanuel du 23/11/2026 sur la fiche
       du Heaume orné en mithril : le coût n'était que sur la page de la recette). Ce sont les chiffres de l'onglet Artisanat
       et de la page de la recette (data/artisanat.json), pas un second calcul : coût des composants au prix du jour, marge
       nette à la médiane vendue des 7 jours, commission déduite, et la marge au plancher du moment quand elle existe.
       Refait le 08/12/2026 (demande d'Emmanuel : une zone plus lisible, avec la médiane vendue des 24 dernières heures) :
       le prix à partir duquel la fabrication rapporte, un tableau des marges selon le prix de vente (médiane des 7 jours,
       médiane des 24 dernières heures, plancher du moment, prix conseillé) et un tableau des composants avec leur part
       du coût. Seules la marge à la médiane des 24 heures et celle au prix conseillé se calculent ici. */
    const ART = fab.length || pcamp || o.classe === "Recette" ? avecRemise(await chargerFacultatif("data/artisanat.json")) : null;
    if (!vivant()) return;
    const lignesCout = [];
    /* Médiane vendue des 24 dernières heures du produit, et unités vendues sur ces 24 heures : clé vendu_24h de la fiche,
       tirée de l'analyse par site_extras.py (08/12/2026, demande d'Emmanuel : la voir à côté de la médiane des 7 jours).
       Clé absente : fiche exportée avant le lot, ou objet que l'analyse ne suit pas ; la ligne n'est alors pas affichée. */
    const v24 = doc.vendu_24h && typeof doc.vendu_24h === "object" ? doc.vendu_24h : null;
    if (ART && Array.isArray(ART.lignes)) {
      const parSpell = new Map(tab(ART.colonnes, ART.lignes).map((a) => [a.spell, a])), com = ART.commission || 0;
      /* Un composant jamais vu à l'hôtel des ventes n'est pas dans l'index, donc sans nom ici : le lien Wowhead dit ce que c'est. */
      const nomC = (i) => { const oc = D.parId.get(i); return oc ? `<a href="#/objet/${i}">${esc(oc.nom)}</a>` : `<a href="${WH(i)}" target="_blank" rel="noopener">${esc(nomHors(ART, i))} ↗</a>`; };
      const pluriel = (n) => n >= 2 ? "s" : "";
      /* Une part en pour cent, en petit sous un montant : la marge rapportée au coût, ou un composant dans le coût.
         Sous-libellés et parts sont des div : l'encart reste lisible le temps qu'un ancien style.css sorte du cache. */
      const partPc = (x, signe) => nb(x) && Number.isFinite(x) ? `<div class="cm-pc">${signe && x > 0 ? "+" : ""}${fmtN(100 * x, Math.abs(x) < 1 ? 1 : 0)}${NBSP}%</div>` : "";
      /* Une ligne du tableau des marges : à quel prix le produit se vend, et ce que la fabrication laisse à ce prix. */
      const casMarge = (lib, sous, prix, marge, cout) => `<tr><th scope="row">${lib}${sous ? `<div class="cm-s">${sous}</div>` : ""}</th>`
        + `<td class="num" data-m="Prix">${nb(prix) ? pieces(prix) : VIDE}</td>`
        + `<td class="num cm-m" data-m="Marge">${nb(marge) ? `<span${marge > 0 ? ' class="plus-t"' : ""}>${pieces(marge)}</span>${cout > 0 ? partPc(marge / cout, true) : ""}` : VIDE}</td></tr>`;
      for (const r of fab) {
        const a = parSpell.get(r[0]);
        if (!a) continue;
        const comps = a.composants || [], sansPrix = sansPrixDe(comps), lies = liesDe(comps), qp = a.qp || 1, chiffree = a.etat !== "non_chiffrable" && nb(a.marge);
        lignesCout.push({ tete: true, t: metierFr(r[1]), h: `<a href="#/recette/${r[0]}">${esc(r[2] || "recette " + r[0])}</a>${qp !== 1 ? `, ${fmtN(qp, 2)} par fabrication` : ""} ${etqRecharge(a.recharge_h ?? null)}` });
        lignesCout.push({ t: "Coût", h: nb(a.cout) ? `<b class="cm-v">${pieces(a.cout)}</b> par fabrication${lies.length ? `, <b>hors ${esc(listeLies(ART, comps))}</b>` : ""} <span class="nd">· ${fmtN(comps.length - lies.length)} composant${pluriel(comps.length - lies.length)} ${quandCout(ART)}${ART.remise ? `, remise de ${ART.remise}${NBSP}% chez les marchands comptée` : ""}</span>`
          : `<span class="nd">non chiffrable</span> : pas de prix pour ${sansPrix.length ? sansPrix.map((x) => nomC(x[0])).join(", ") : "un composant"}` });
        if (lies.length) lignesCout.push({ t: "À obtenir", h: mentionLies(ART, a) });
        /* Le prix de vente à partir duquel une fabrication ne perd plus rien, commission comprise. */
        const seuil = nb(a.cout) && a.cout > 0 && com < 1 ? Math.ceil(a.cout / (qp * (1 - com))) : null;
        if (seuil != null) lignesCout.push({ t: "Rentable dès", h: `<b class="cm-v">${pieces(seuil)}</b> ${qp !== 1 ? "la pièce vendue" : "à la vente"} <span class="nd">· commission de ${fmtN(100 * com)}${NBSP}% comprise</span>` });
        const cas = [];
        if (chiffree) {
          cas.push(casMarge("à la médiane vendue des 7 jours", a.vendus_j > 0 ? `${fmtQ(a.vendus_j)} vendu${pluriel(a.vendus_j)} par jour` : "", a.med_vendu_7j, a.marge, a.cout));
          if (v24) cas.push(nb(v24.mediane)
            ? casMarge("à la médiane vendue des 24 dernières heures", `${nb(v24.vendus) ? `${fmtN(v24.vendus)} vendu${pluriel(v24.vendus)}` : ""}${nb(a.med_vendu_7j) && a.med_vendu_7j > 0 ? `${nb(v24.vendus) ? " · " : ""}${variation(v24.mediane / a.med_vendu_7j - 1, null, "Médiane vendue des 24 dernières heures contre celle des 7 jours")} contre les 7 jours` : ""}`,
              v24.mediane, Math.round(qp * v24.mediane * (1 - com) - a.cout), a.cout)
            : casMarge("à la médiane vendue des 24 dernières heures", "aucune vente en 24 heures", null, null, a.cout));
          if (nb(a.marge_instant)) cas.push(casMarge(`au plancher du moment${a.fragile ? " " + etqFragile({ fragile: true, marge7: a.marge }) : ""}`, `le moins cher en vente${mentionPlafond(a, ART.plancher_max)}`,
            nb(a.revente_instant) ? a.revente_instant : a.plancher_instant, a.marge_instant, a.cout));
          if (c && nb(c.prix) && nb(a.cout)) cas.push(casMarge("au prix conseillé", "s'il trouve preneur", c.prix, Math.round(qp * c.prix * (1 - com) - a.cout), a.cout));
        }
        /* Deux tableaux côte à côte sur grand écran, l'un sous l'autre ailleurs : ce que la fabrication laisse selon le prix
           de vente, et ce que pèse chaque composant dans son coût. */
        const tMarges = chiffree ? `<div><table class="cm"><thead><tr><th scope="col">Si le produit se vend</th><th scope="col" class="num">${qp !== 1 ? "Prix de la pièce" : "Prix de vente"}</th><th scope="col" class="num">Marge nette</th></tr></thead><tbody>${cas.join("")}</tbody></table>`
          + `<p class="cm-n">Marge par fabrication${qp !== 1 ? ` de ${fmtN(qp, 2)} pièces` : ""}, commission de ${fmtN(100 * com)}${NBSP}% déduite ; en petit, la marge rapportée au coût.${lies.length ? ` Le coût ne compte pas ${esc(listeLies(ART, comps))}.` : ""}</p></div>` : "";
        const tComps = comps.length ? `<div><table class="cm cm-c"><thead><tr><th scope="col">Composant</th><th scope="col" class="num">Coût</th></tr></thead><tbody>${comps.map(([i, q, pu, src], k) => {
          const tot = pu != null ? pu * q : null, part = tot != null && a.cout > 0 ? tot / a.cout : null;
          return `<tr${part != null ? ` style="--part:${Math.max(0, Math.min(100, Math.round(100 * part)))}%"` : ""}><th scope="row"><span class="cm-q">${fmtN(q, 2)}${NBSP}×</span> ${nomC(i)}<div class="cm-s">${origineComp(ART, i, pu, src, comps[k])}</div></th>`
            + `<td class="num">${tot != null ? `${pieces(tot)}${partPc(part, false)}` : `<span class="nd">${src === "lie" ? "à obtenir" : "pas de prix"}</span>`}</td></tr>`; }).join("")}</tbody></table>`
          + `${nb(a.cout) ? `<p class="cm-n">En petit, la part du composant dans le coût, que le trait doré reprend.</p>` : ""}</div>` : "";
        if (!chiffree) lignesCout.push({ t: "Marge nette", h: `<span class="nd">non chiffrable aujourd'hui</span> : ${esc(RAISONS[a.raison] || "produit sans vente récente ou composant sans prix")}` });
        if (tMarges || tComps) lignesCout.push({ large: true, h: `<div class="cm-2${tMarges && tComps ? "" : " seul"}">${tMarges}${tComps}</div>` });
        if (aMarchand(ART, comps)) lignesCout.push({ t: "Ma remise", h: `${choixRemise()} <span class="nd">chez les marchands, selon votre réputation</span> ${aide("remise")}` });
      }
    }
    const blocCout = blocApprendre(lignesCout, fab.length > 1 ? "Coût de fabrication et marge, recette par recette" : "Coût de fabrication et marge", "margesFab");
    /* L'objet est lui-même un plan : ce que coûte et ce que laisse la fabrication qu'il enseigne, avec ses composants, en
       tête de la fiche (02/12/2026). La ligne d'artisanat est celle dont la colonne plan est cet objet. */
    const ipl = ART && Array.isArray(ART.lignes) ? ART.colonnes.indexOf("plan") : -1;
    const blocRenta = ipl < 0 ? "" : tab(ART.colonnes, ART.lignes.filter((l) => l[ipl] === id)).map((a) => blocRentable(a, ART, o)).join("");
    const nomRecette = (s, pid) => { const pr = D.parId.get(pid); return `<a href="#/recette/${s}">${esc(pr ? pr.nom : "la recette " + s)}</a>`; };
    const avisC = avisCampObj(o) + (pcamp ? avisCamp({ camp: campVuPlan(pcamp), lien: pcamp.lien, plan: id, info: pcamp, soi: true, enseigne: (pcamp.recettes || []).map(([s, pid]) => nomRecette(s, pid)).join(", ") }) : "")
      + fab.map((r) => avisCamp({ camp: campVu(r[5], r[0]), lien: r[6], plan: r[7], metier: r[1], info: campsDoc[r[7]], recette: fab.length > 1 ? (r[2] || "recette " + r[0]) : null })).join("");
    /* Caisse détournée : elle rapporte de la Faveur de marchand, et la page #/faveur dit ce que cette Faveur achète. */
    const caissesFav = (D.meta.faveur && D.meta.faveur.caisses) || {}, ptsFav = caissesFav[id];
    const avisFav = id in caissesFav ? `<p class="avis-c mien"><b>Caisse détournée.</b> Remplie et remise, elle rapporte de la Faveur de marchand${nb(ptsFav) ? ` : <b>${fmtN(ptsFav)}</b> points de base, hors bonus de performance (valeur de l'addon WaylaidCost) ${AVJ}` : ""}. <a href="#/faveur">Tout ce que la Faveur de marchand achète</a>.</p>` : "";
    const sous = [o.en ? esc(o.en) : null, o.classe ? `<b>${esc(classeTexte(o))}</b>` : null, o.qual ? `<b>${esc(QUAL_LIB[o.qual] || o.qual)}</b>` : null, nb(o.niv) ? `niveau ${o.niv}` : null, o.emp ? "empilable" : null,
      ...sourcesTexte(doc.sources, doc.noeud).map(esc), etqBis(o.id), etqCampObj(o.id), `<a href="${WH(o.id)}" target="_blank" rel="noopener">Wowhead ↗</a>`].filter(Boolean).join(" · ");
    const fj = [...four.values()];
    const fmoy = fj.length ? { lo: Math.round(fj.reduce((s, f) => s + f.surs, 0) / fj.length), hi: Math.round(fj.reduce((s, f) => s + f.surs + f.probables + f.possibles, 0) / fj.length), n: fj.length } : null;
    /* Un seul compte de ventes au premier niveau (05/12/2026) : celui des listes, sur 7 jours. La fourchette (sûres,
       probables, possibles) et le compte par prix restent dans l'analyse repliée, où ils sont expliqués. */
    const preuves = [...preuvesVente(o, doc), !c && heuresLib ? `meilleures heures <b>${heuresLib}</b>` : null].filter(Boolean);
    const ventesP = c && nb(c.ventes_j_prix) ? `${fmtQ(c.ventes_j_prix)} par jour${nb(c.part_prix) ? `<span class="sec">${pctTxt(c.part_prix)} des ventes</span>` : ""}` : null;
    const faitsV = c ? [nb(c.duree_h) ? ["Durée d'annonce", `${fmtN(c.duree_h)}${NBSP}h`] : null,
      c.ventes_j_prix === 0 ? ["Délai de vente attendu", "aucune vente à ce prix en 7 jours"] : delaiTxt(c.delai_h) ? ["Délai de vente attendu", delaiTxt(c.delai_h)] : null,
      ventesP ? ["Ventes à ce prix ou plus", ventesP] : null, heuresLib ? ["Meilleures heures", heuresLib] : null].filter(Boolean) : [];
    const noteV = c ? [c.regle ? String(c.regle).replace(/\s*\.?\s*$/, ".") : null, nb(c.devant) ? `${fmtN(c.devant)} unité${c.devant > 1 ? "s" : ""} en vente à ce prix ou moins.` : null,
      nb(c.prix_quartile) ? `Le premier quartile des annonces est à ${prixTexte(c.prix_quartile)}, où presque rien ne se vend : la médiane vendue des ${c.fenetre || "7 jours"} est à ${prixTexte(c.mediane)}.` : null].filter(Boolean).join(" ") : "";
    /* Les ventes par heure du jour, en frise dans le bloc de décision (05/12/2026) : la même lecture que la carte
       repliée plus bas (meilleures heures dans la couleur des ventes, les autres dans celle des dépôts), sans axe. */
    const ph = Array.isArray(doc.profil_heures) && doc.profil_heures.length === 24 && doc.profil_heures.some((x) => x > 0) ? doc.profil_heures.map((x) => Number(x) || 0) : null;
    const bestH = new Set(heuresOk || []), maxH = ph ? Math.max(...ph) : 0;
    const frise = ph ? `<div class="v-heures"><div class="vh-t">Ventes par heure, sur 7 jours${bestH.size ? ` <span class="vh-m"><i style="background:${C.vendus}"></i>meilleures heures</span>` : ""}</div>
          <div class="vh-b" role="img" aria-label="Unités vendues par heure du jour, heure de Paris, sur 7 jours${heuresLib ? ". Meilleures heures : " + heuresLib : ""}.">${ph.map((x, i) => `<i style="height:${Math.max(4, Math.round(100 * x / maxH))}%;background:${!bestH.size || bestH.has(i) ? C.vendus : C.dep}" title="De ${i} h à ${(i + 1) % 24} h : ${fmtN(x, 1)} vendus en 7 jours"></i>`).join("")}</div>
          <div class="vh-x" aria-hidden="true"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div></div>` : "";
    const verdict = `<section class="verdict${c ? "" : " seul"}" aria-label="Verdict">
        <div class="v-g"><div class="v-q">Se vend-il ? ${aide("verdict")}</div>
          <div class="v-rep n${niveau}"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".7"/>${ICONES_V[niveau]}</svg>${VERDICTS[niveau]}</div>
          <ol class="v-echelle" aria-label="Échelle du verdict">${VERDICTS.map((v, i) => `<li class="${i === niveau ? `actif n${i}` : ""}"${i === niveau ? ' aria-current="true"' : ""}>${v}</li>`).join("")}</ol>
          <ul class="v-preuve">${preuves.map((x) => `<li>${x}</li>`).join("")}</ul>${c ? "" : frise}</div>
        ${c ? `<div class="v-d"><div class="v-l">Prix conseillé pour poster ${aide("conseil")}</div><div class="v-prix">${pieces(c.prix)}</div>${noteV ? `<p class="v-note">${esc(noteV)}</p>` : ""}
          ${faitsV.length ? `<dl class="v-faits">${faitsV.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}${frise}</div>` : ""}
      </section>`;
    /* Fiche à deux niveaux (05/12/2026) : la décision en haut, l'analyse repliée dessous. Une carte d'analyse devient un
       bloc replié dont l'en-tête sert de poignée ; son état tient tant que le lecteur reste sur la fiche. Une carte
       qui n'a pas la forme attendue reste telle quelle, dépliée. */
    const plier = (idp, html, note, ouvert) => {
      const m = html ? /^<section class="carte([^"]*)"([^>]*)><div class="carte-tete">([\s\S]*?)<\/div>([\s\S]*)<\/section>$/.exec(html.trim()) : null;
      return m ? `<details class="carte pli-k${m[1]}" data-pli="${idp}"${(plis.has(idp) ? plis.get(idp) : !!ouvert) ? " open" : ""}${m[2]}><summary class="carte-tete">${m[3]}${note ? `<span class="pli-r">${note}</span>` : ""}</summary><div class="pli-k-c">${m[4]}</div></details>` : (html || "");
    };
    /* Ventes et annonces par prix (25/11/2026, demande d'Emmanuel : voir où l'objet se vend vraiment, pas seulement
       le plancher affiché) : sous le verdict, avant les courbes. */
    const vp = doc.ventes_prix && Array.isArray(doc.ventes_prix.tranches) && doc.ventes_prix.tranches.length ? doc.ventes_prix : null;
    let blocVP = "";
    if (vp) {
      const tr = vp.tranches.filter((x) => Array.isArray(x) && x.length === 4), rep = vp.reperes || {}, maxq = Math.max(1, ...tr.map((x) => Math.max(x[2] || 0, x[3] || 0)));
      /* bornes à deux chiffres significatifs : sans les zéros (« 1 po 20 », « 78 pa », « 1 pa 44 ») */
      const court = (x) => { const po = Math.floor(x / 10000), pa = Math.floor((x % 10000) / 100), pc = x % 100;
        return po ? `${po.toLocaleString("fr-FR")} po${pa || pc ? " " + p2(pa) : ""}${pc && po < 100 ? " " + p2(pc) : ""}` : pa ? `${pa} pa${pc ? " " + p2(pc) : ""}` : `${pc} pc`; };
      const borneTxt = ([bas, haut]) => bas == null ? `moins de ${court(haut)}` : haut == null ? `plus de ${court(bas)}` : bas === haut ? court(bas) : `${court(bas)} à ${court(haut)}`;
      const resume = [`<b>${fmtN(vp.vendus)}</b> vendu${vp.vendus > 1 ? "s" : ""} en ${fmtN(vp.jours, 1)}${NBSP}jours`, `<b>${fmtN(vp.en_vente)}</b> en vente au dernier relevé`,
        c && nb(c.part_prix) ? `<b>${pctTxt(1 - c.part_prix)}</b> des ventes sous le prix conseillé` : null].filter(Boolean).join(" · ");
      blocVP = `<section class="carte vp" aria-labelledby="t-vp"><div class="carte-tete"><h3 id="t-vp">Ventes et annonces par prix</h3>${aide("ventesPrix")}</div>
        <p class="carte-sous">${resume}</p>
        <div class="legende"><span><span class="cle rect" style="background:${C.vendus}"></span>vendus en 7 jours</span><span><span class="cle rect" style="background:${C.pl}"></span>en vente maintenant</span></div>
        <ul class="vp-l">${tr.map((x, i) => {
          const v = x[2] || 0, a = x[3] || 0, tags = (i === rep.conseil ? '<span class="vp-t c">prix conseillé</span>' : "") + (i === rep.mediane ? '<span class="vp-t m">médiane vendue</span>' : "");
          return `<li class="${i === rep.conseil ? "ic" : ""}${i === rep.mediane ? " im" : ""}"><span class="vp-p">${esc(borneTxt(x))}${tags}</span><span class="vp-b"><i style="width:${(100 * v / maxq).toFixed(1)}%;background:${C.vendus}"></i><i style="width:${(100 * a / maxq).toFixed(1)}%;background:${C.pl}"></i></span><span class="vp-q"><b title="vendus en 7 jours">${fmtN(v)}</b><span title="en vente maintenant">${fmtN(a)}</span></span></li>`;
        }).join("")}</ul></section>`;
      blocVP = plier("o-vp", blocVP, "où il se vend vraiment");
    }
    /* cartes de l'analyse : chacune n'existe que si sa donnée existe */
    const K = {}, apres = [];
    const joursFour = jours.filter((j) => four.has(j));
    if (joursFour.length) {
      const ref = joursFour.filter((j) => f7.has(j)), base = ref.length ? ref : joursFour.slice(-1), moy = (fn) => base.reduce((a, j) => a + fn(four.get(j)), 0) / base.length;
      const lo = moy((f) => f.surs), hi = moy((f) => f.surs + f.probables + f.possibles), sansF = jours.some((j) => !four.has(j) && parJour.has(j));
      K.four = (`<section class="carte" aria-labelledby="t-four"><div class="carte-tete"><h3 id="t-four">Ventes par jour, en fourchette</h3>${aide("fourchette")}</div>
        <div class="f-chiffres"><b>${hi > lo ? `${fmtN(lo)} à ${fmtN(hi)}` : fmtN(lo)}</b><span>ventes par jour, ${base.length > 1 ? `en moyenne sur ${base.length} jours mesurés` : `le ${esc(dateFr(base[0], true))}`}</span></div>
        <div class="legende"><span><span class="cle rect" style="background:${C.vendus}"></span>ventes sûres</span><span><span class="cle rect" style="background:${C.dep}"></span>probables et possibles en plus</span>${sansF ? `<span><span class="cle rect" style="background:${C.neutre}"></span>jour sans fourchette</span>` : ""}</div>
        <div class="graphique" id="g-four"></div>
        <details class="tableau-vue"><summary>Les mêmes données en tableau</summary><div class="tv-cadre"><table class="tv"><thead><tr><th scope="col">Jour</th><th scope="col">Sûres</th><th scope="col">Probables</th><th scope="col">Possibles</th><th scope="col">Fourchette</th><th scope="col">Sorties sans vente</th></tr></thead><tbody>
          ${[...joursFour].reverse().map((j) => { const f = four.get(j); return `<tr><td>${dateCourt(j)}</td><td>${fmtN(f.surs)}</td><td>${fmtN(f.probables)}</td><td>${fmtN(f.possibles)}</td><td>${fmtN(f.surs)} à ${fmtN(f.surs + f.probables + f.possibles)}</td><td>${fmtN(f.exclus)}</td></tr>`; }).join("")}</tbody></table></div></details></section>`);
      apres.push(() => barres($("#g-four"), { n: jours.length, titre: "Ventes sûres, probables et possibles par jour.", bande: (i) => { const j = journee(jours[i]); return j && !j.complet; },
        piles: (i) => { const f = four.get(jours[i]), l = serie[i]; return f ? [{ v: f.surs, c: C.vendus }, { v: f.probables + f.possibles, c: C.dep }] : [{ v: l ? l.vendus : 0, c: C.neutre }]; },
        nomme: (i, slot) => etiquettesFin(jours.length, slot, 44)(i) ? dateCourt(jours[i]) : null,
        bulle: (i) => { const f = four.get(jours[i]), l = serie[i]; return `<div class="t">${esc(dateFr(jours[i]))}</div>` + (f ? rangee(C.vendus, "Ventes sûres", fmtN(f.surs)) + rangee(C.dep, "Probables", fmtN(f.probables)) + rangee(C.dep, "Possibles", fmtN(f.possibles))
          + rangee(null, "Fourchette", `${fmtN(f.surs)} à ${fmtN(f.surs + f.probables + f.possibles)}`) + rangee(null, "Valeur centrale", fmtN(f.surs + f.probables)) + (f.exclus != null ? rangee(null, "Sorties sans vente", fmtN(f.exclus)) : "")
          : rangee(C.neutre, "Vendus, sans fourchette", fmtN(l ? l.vendus : 0))) + noteJour(jours[i]); } }));
    }
    const pr = doc.profondeur && Array.isArray(doc.profondeur.niveaux) && doc.profondeur.niveaux.length ? doc.profondeur : null;
    if (pr) {
      const nv = pr.niveaux.filter((x) => Array.isArray(x) && nb(x[0]) && nb(x[1])), maxq = Math.max(1, ...nv.map((x) => x[1])), somme = nv.reduce((a, x) => a + x[1], 0);
      const total = nb(pr.total) ? pr.total : somme + (pr.reste || 0), ic = c ? nv.findIndex((x) => x[0] > c.prix) : -1, ligneC = c ? `<li class="conseil"><span class="pp">${pieces(c.prix)}</span><span class="trait">prix conseillé</span></li>` : "";
      let cumul = 0;
      K.prof = (`<section class="carte" aria-labelledby="t-prof"><div class="carte-tete"><h3 id="t-prof">Profondeur du marché</h3>${aide("profondeur")}</div>
        <p class="carte-sous">${fmtN(total)} unité${total > 1 ? "s" : ""} en vente au dernier relevé, de la moins chère à la plus chère</p>
        <ul class="prof">${nv.map(([px, q], i) => { cumul += q; return (i === ic ? ligneC : "") + `<li tabindex="0" data-bulle="${esc(JSON.stringify({ p: px, q, cumul }))}"><span class="pp">${pieces(px)}</span><span class="pb"><i style="width:${(100 * q / maxq).toFixed(1)}%"></i></span><span class="pq">${fmtN(q)}</span></li>`; }).join("")}
          ${c && ic < 0 ? ligneC : ""}${pr.reste > 0 ? `<li class="reste">et ${fmtN(pr.reste)} unité${pr.reste > 1 ? "s" : ""} plus chère${pr.reste > 1 ? "s" : ""}</li>` : ""}</ul></section>`);
    }
    if (ph) {
      const best = new Set(heuresOk || []), totalH = ph.reduce((a, x) => a + x, 0), pic = ph.indexOf(Math.max(...ph)), coul = (i) => !best.size || best.has(i) ? C.vendus : C.dep;
      K.heures = (`<section class="carte" aria-labelledby="t-heures"><div class="carte-tete"><h3 id="t-heures">Ventes par heure du jour</h3>${aide("heures")}</div>
        ${best.size ? `<div class="legende"><span><span class="cle rect" style="background:${C.vendus}"></span>meilleures heures</span><span><span class="cle rect" style="background:${C.dep}"></span>autres heures</span></div>` : '<p class="carte-sous">Unités vendues par heure de Paris, sur 7 jours</p>'}
        <div class="graphique" id="g-heures"></div>
        <details class="tableau-vue"><summary>Les mêmes données en tableau</summary><div class="tv-cadre"><table class="tv"><thead><tr><th scope="col">Heure de Paris</th><th scope="col">Vendus en 7 jours</th><th scope="col">Part</th></tr></thead><tbody>
          ${ph.map((x, i) => `<tr><td>${i} h à ${(i + 1) % 24} h${best.has(i) ? " *" : ""}</td><td>${fmtN(x, 1)}</td><td>${pctTxt(x / totalH)}</td></tr>`).join("")}</tbody></table></div>${best.size ? '<p class="petit">* meilleures heures pour vendre</p>' : ""}</details></section>`);
      apres.push(() => barres($("#g-heures"), { n: 24, H: 176, titre: "Unités vendues par heure du jour, heure de Paris, sur 7 jours.", piles: (i) => [{ v: ph[i], c: coul(i) }],
        nomme: (i, slot) => i % (slot * 3 >= 30 ? 3 : 6) === 0 ? i + " h" : null, etiquette: (i) => i === pic ? `${fmtN(ph[i])} à ${i} h` : null,
        bulle: (i) => `<div class="t">De ${i} h à ${(i + 1) % 24} h, heure de Paris</div>` + rangee(coul(i), "Vendus en 7 jours", fmtN(ph[i], 1)) + rangee(null, "Part des ventes", pctTxt(ph[i] / totalH)) }));
    }
    const pal = Array.isArray(doc.paliers) ? doc.paliers.filter((x) => x && x.palier != null && nb(x.n)) : [];
    if (pal.length) K.pal = (`<section class="carte" aria-labelledby="t-pal"><div class="carte-tete"><h3 id="t-pal">À quel prix ça part</h3>${aide("paliers")}</div>
      <div class="tv-cadre"><table class="tv pal"><thead><tr><th scope="col">Prix de l'annonce</th><th scope="col">Posées</th><th scope="col">Vendues</th><th scope="col">En 1 h</th><th scope="col">Perdues</th><th scope="col">En vente</th></tr></thead><tbody>
        ${pal.map((x) => `<tr><td>${esc(x.palier)}</td><td>${fmtN(x.n)}</td><td><b>${fmtN(x.vendu)}</b>${x.n > 0 && nb(x.vendu) ? ` <span class="nd">(${pctTxt(x.vendu / x.n)})</span>` : ""}</td><td>${fmtN(x.vendu_1h)}</td><td>${fmtN(x.perdu)}</td><td>${fmtN(x.encore)}</td></tr>`).join("")}</tbody></table></div></section>`);
    const comp = doc.composant_de || [];
    if (fab.length || comp.length) {
      const avec = comp.map((r) => ({ r, pr: r[3] ? D.parId.get(r[3]) : null })), vus = avec.filter((x) => x.pr).sort((a, b) => (b.pr.vj || 0) - (a.pr.vj || 0)), sans = avec.filter((x) => !x.pr);
      const li = ({ r, pr }) => `<li><div><a class="nom ${qcl(pr.qual)}" href="#/recette/${r[0]}">${esc(pr.nom)}</a><span class="en">${esc(r[2] || "recette " + r[0])} · ${esc(metierFr(r[1]))}</span></div><div class="r-d">${nb(pr.mv7) ? pieces(pr.mv7) : '<span class="nd">pas de vente</span>'}<span class="en">${fmtQ(pr.vj)} vendus par jour</span></div></li>`;
      K.rec = (`<section class="carte" aria-labelledby="t-rec"><div class="carte-tete"><h3 id="t-rec">Recettes liées</h3>${aide("recettes")}</div>
        ${fab.length ? `<h4>Fabriqué par</h4><ul class="recettes">${fab.map((r) => `<li><div><span class="nom-l"><a class="nom" href="#/recette/${r[0]}">${esc(r[2] || "recette " + r[0])}</a>${etqCamp(campVu(r[5], r[0]), r[1], r[6], campsDoc[r[7]])}</span><span class="en">${esc(metierFr(r[1]))}${r[3] ? ", niveau " + fmtN(r[3]) : ""}${r[4] && r[4] !== 1 ? `, ${fmtN(r[4], 2)} par fabrication` : ""}</span></div></li>`).join("")}</ul>` : ""}
        ${comp.length ? `<h4>Entre dans ${fmtN(comp.length)} recette${comp.length > 1 ? "s" : ""}</h4><ul class="recettes">${vus.slice(0, 5).map(li).join("")}</ul>
          ${vus.length > 5 || sans.length ? `<details class="suite"><summary>Tout voir (${fmtN(Math.max(0, vus.length - 5) + sans.length)} de plus)</summary>${vus.length > 5 ? `<ul class="recettes">${vus.slice(5).map(li).join("")}</ul>` : ""}
          ${sans.length ? `<ul class="recettes"><li><span class="autres">${vus.length ? "Aussi, sans" : "Sans"} produit vu à l'hôtel des ventes : ${sans.map(({ r }) => `<a href="#/recette/${r[0]}">${esc(r[2] || "recette " + r[0])}</a> (${esc(metierFr(r[1]))})`).join(", ")}.</span></li></ul>` : ""}</details>` : ""}` : ""}</section>`);
    }
    const fait = (k, v, sec) => `<div><dt>${k}</dt><dd>${v}${sec ? `<span class="sec">${sec}</span>` : ""}</dd></div>`;
    /* Tension du marché (02/12/2026) : le score de la dernière journée complète, ses quatre conditions et sa lecture. */
    const tn = doc.tension && nb(doc.tension.score) ? doc.tension : null;
    if (tn) {
      const cd = tn.conditions || [], cond = (i, k, v, s) => fait(`<span class="${cd[i] ? "t-oui" : "t-non"}">${cd[i] ? "✓" : "✗"}</span> ${k}`, v, s);
      const etat = tn.deja ? "deja" : tn.forte || tn.score === 4 ? "fort" : tn.score === 3 ? "moyen" : "";
      const lecture = tn.deja ? "Déjà en hausse : la médiane vendue a dépassé celle de la veille de plus de 5 %. Après un saut, le prix retombe plus souvent qu'il ne monte."
        : tn.forte ? "Signal fort : l'écoulement tient et le plancher dépasse la médiane vendue de 10 %, les annonces les moins chères sont absorbées avant la photo suivante."
        : tn.score === 4 ? "Les quatre conditions sont réunies : le stock fond, l'écoulement tient, le plancher décolle."
        : tn.score === 3 ? "Trois conditions sur quatre : le marché se tend, sans signal fort." : tn.score === 2 ? "Deux conditions sur quatre : rien de net." : "Pas de tension : l'offre couvre la demande.";
      K.tn = (`<section class="carte" aria-labelledby="t-tension"><div class="carte-tete"><h3 id="t-tension">Tension du marché, ${esc(dateFr(tn.jour, true))}</h3>${aide("tension")}</div>
        <div class="tn-score ${etat}">${tn.score}/4${tn.forte && !tn.deja ? '<span class="tn-tag">forte</span>' : ""}${tn.deja ? '<span class="tn-tag">déjà en hausse</span>' : ""}</div><p class="carte-sous">${lecture}</p>
        <dl class="faits">${cond(0, "Couverture", `${fmtN(tn.couv, 2)}${NBSP}j`, "stock de fin de journée rapporté aux ventes du jour, sous 0,3 j")}${cond(1, "Écoulement", pctTxt(tn.ecoul), "vendus pour 100 déposés, 50 % au moins")}
          ${cond(2, "Stock de fin de journée", nb(tn.dstock) ? `${fmtN(100 * tn.dstock)}${NBSP}% de la veille` : VIDE, "sous 70 % de la veille")}${cond(3, "Plancher", `${fmtN(tn.pl_med, 2)} fois la médiane vendue`, "au-dessus de la médiane vendue du jour")}</dl></section>`);
    }
    K.chiffres = (`<section class="carte" aria-labelledby="t-chiffres"><div class="carte-tete"><h3 id="t-chiffres">Les chiffres des 7 jours</h3>${aide("ecoulement", "Écoulement et heures de stock")}</div>
      <dl class="faits">${fait(fmoy && fmoy.hi > 0 ? "Vendus par jour, compte d'origine" : "Vendus par jour", fmtQ(o.vj))}${fait("Or vendu par jour", montant(o.valj), `${prixTexte(val7)} sur la fenêtre`)}
        ${fait("Médiane vendue", pieces(o.mv7))}${fait("Dernier jour vendu", pieces(o.mv1), nb(o.tend) ? `${variation(o.tend)} contre la médiane des 7 jours` : "")}
        ${fait("Plancher du dernier jour", pieces(o.pl), `relevés du ${esc(dateFr(o.dernier, true))}`)}${fait("Déposés par jour", fmtQ(o.dep), `${fmtN(dep7)} sur la fenêtre`)}
        ${fait("Écoulement", pctTxt(o.taux))}${fait("Heures de stock", heuresTxt(hsUtile(o)), `${fmtN(stockFin)} en vente en fin de journée`)}
        ${nb(instantDe(doc).st) ? fait("En vente au dernier relevé", fmtN(instantDe(doc).st)) : fait("En vente, médiane du jour", fmtN(o.st))}${fait("Expirés pour 100 vendus", v7 ? fmtN(100 * ex7 / v7) : VIDE, `${fmtN(ex7)} unités expirées`)}
        ${fait(`Depuis le ${esc(dateFr(o.premier, true))}`, `${fmtN(o.vtot)} vendus`, prixTexte(o.valtot))}</dl></section>`);
    const sorties = serie.some((l) => l && ventes(l).f && ventes(l).f.exclus != null);
    /* L'analyse, repliée : ventes par prix, par heure, courbes par jour, profondeur, recettes liées, puis la tension
       et tous les chiffres. La mention à droite de chaque titre dit ce qu'on y trouve. */
    const nRec = fab.length + comp.length, ouvertPV = plis.has("o-pv") ? plis.get("o-pv") : !!p.get("fenetre");
    const chiffres = [K.tn, K.four, K.pal, K.chiffres].filter(Boolean);
    const blocChiffres = `<details class="carte pli-k" data-pli="o-chiffres"${plis.get("o-chiffres") ? " open" : ""}><summary class="carte-tete"><h3>${K.tn ? "Tension et tous les chiffres" : "Tous les chiffres"}</h3><span class="pli-r">${[tn ? `tension ${tn.score}/4` : null, K.four ? "fourchette de ventes" : null, "7 jours"].filter(Boolean).join(", ")}</span></summary><div class="pli-k-c"><div class="grille-2">${chiffres.join("")}</div></div></details>`;
    vue.innerHTML = `${enteteObjet(o)}<p class="o-sous">${sous}</p>${avisFav}${avisC}${blocPlan}${blocRenta}${verdict}${blocCout}${blocFab}${blocVP}${blocBis(o)}
      ${plier("o-heures", K.heures, heuresLib ? `meilleures heures ${heuresLib}` : "")}
      <details class="carte pli-k" data-pli="o-pv"${ouvertPV ? " open" : ""}><summary class="carte-tete"><h3>Prix, stock et volumes par jour</h3>${aide("pv")}<span class="pli-r">la tendance, jour par jour</span></summary><div class="pli-k-c">
        <div class="g-tete"><div class="segments" role="group" aria-label="Fenêtre de temps">${FEN.filter(([k]) => k !== "90" || fenetre === "90" || tous.length > 30).map(([k, v]) => `<button type="button" id="o-f-${k}" data-fenetre="${k}" class="${k === fenetre ? "actif" : ""}" aria-pressed="${k === fenetre}">${v}</button>`).join("")}</div></div>
        <div class="legende"><span><span class="cle" style="border-color:${C.med}"></span>médiane vendue</span><span><span class="cle" style="border-color:${C.pl}"></span>plancher</span><span><span class="cle" style="border-color:${C.stock}"></span>en vente, médiane du jour</span><span><span class="cle fine" style="border-color:${C.stockfin}"></span>en fin de journée</span><span><span class="cle rect" style="background:${C.dep}"></span>déposés</span><span><span class="cle rect" style="background:${C.vendus}"></span>vendus</span>${jours.some((j) => { const x = journee(j); return x && !x.complet; }) ? '<span><span class="cle rect" style="background:var(--bg-3)"></span>collecte incomplète ou en cours</span>' : ""}</div>
        <div class="graphique" id="g-pv"></div>
        ${fenetre !== "tout" && Number(fenetre) > tous.length ? `<p class="petit">La collecte de cet objet commence le ${esc(dateFr(premier))} : ${fmtN(tous.length)} jour${tous.length > 1 ? "s" : ""} disponible${tous.length > 1 ? "s" : ""}.</p>` : ""}
        <details class="tableau-vue"><summary>Les mêmes données en tableau</summary><div class="tv-cadre"><table class="tv large"><thead><tr>${["Jour", "Déposés", "Vendus", "Écoulement", "Or vendu", "Médiane vendue", "Plancher", "Premier quartile", "Médiane des annonces", "En vente", "En fin de journée", "Annonces", "Expirés", "Retraits", "Incertains", ...(sorties ? ["Sorties sans vente"] : []), "Relevés", "Heures"].map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead><tbody>
          ${serie.map((l, i) => [l, jours[i]]).reverse().filter(([l]) => l).map(([l, j]) => { const x = ventes(l), jj = journee(j); return `<tr class="${jj && !jj.complet ? "gris" : ""}"><td>${dateCourt(j)}${jj && !jj.complet ? " *" : ""}</td><td>${fmtN(l.deposes)}</td><td>${ventesTxt(l)}</td><td>${l.deposes >= 20 ? pctTxt(x.v / l.deposes) : VIDE}</td><td>${montant(l.valeur)}</td><td>${l.vendus ? pieces(l.med_vendu) : VIDE}</td><td>${pieces(l.plancher)}</td><td>${pieces(l.p25)}</td><td>${pieces(l.med_annonces)}</td><td>${fmtN(l.stock)}</td><td>${fmtN(l.stock_fin)}</td><td>${fmtN(l.annonces)}</td><td>${fmtN(l.expires)}</td><td>${fmtN(l.retraits)}</td><td>${fmtN(l.incertains)}</td>${sorties ? `<td>${x.f ? fmtN(x.f.exclus) : VIDE}</td>` : ""}<td>${fmtN(l.releves)}</td><td>${heuresTxt(jj && jj.heures)}</td></tr>`; }).join("")}</tbody></table></div>
          <p class="petit">* collecte incomplète ou journée en cours</p></details>
      </div></details>
      ${plier("o-prof", K.prof, pr && nb(pr.total) ? `${fmtN(pr.total)} en vente` : "")}
      ${plier("o-rec", K.rec, nRec ? `${fmtN(nRec)} recette${nRec > 1 ? "s" : ""}` : "")}
      ${blocChiffres}`;
    majEpingles();
    $$("[data-fenetre]", vue).forEach((b) => b.addEventListener("click", () => majHash({ fenetre: b.dataset.fenetre })));
    graphiquePanneaux($("#g-pv"), { jours, titre: `Prix, stock et volumes par jour de ${o.nom}.`, vide: "Aucun relevé sur cette fenêtre.",
      haut: { titre: "Prix", borner: true, lignes: [{ couleur: C.pl, valeurs: serie.map((l) => l ? l.plancher : null) }, { couleur: C.med, valeurs: serie.map((l) => l && l.vendus ? l.med_vendu : null) }] },
      stock: { titre: "Stock en vente, en unités", lignes: [{ couleur: C.stock, valeurs: serie.map((l) => l ? l.stock : null) }, { couleur: C.stockfin, fin: true, valeurs: serie.map((l) => l ? l.stock_fin : null) }] },
      bas: { titre: "Volumes, en unités", barres: [{ couleur: C.dep, valeurs: serie.map((l) => l ? (l.deposes || 0) : 0) }, { couleur: C.vendus, valeurs: serie.map((l) => ventes(l).v) }] },
      bande: (i) => { const j = journee(jours[i]); return j && !j.complet; },
      moustache: (i) => { const x = ventes(serie[i]); return x.f && x.hi > x.lo ? [x.lo, x.hi] : null; },
      bulle: (i) => {
        const l = serie[i];
        if (!l) return `<div class="t">${esc(dateFr(jours[i]))}</div>` + rangee(null, "Relevés", "aucun") + noteJour(jours[i]);
        const x = ventes(l);
        return `<div class="t">${esc(dateFr(jours[i]))}</div>` + rangee(C.med, "Médiane vendue", l.vendus && nb(l.med_vendu) ? pieces(l.med_vendu) : "aucune vente") + rangee(C.pl, "Plancher", pieces(l.plancher))
          + rangee(C.stock, "En vente, médiane du jour", fmtN(l.stock)) + rangee(C.stockfin, "En fin de journée", fmtN(l.stock_fin))
          + rangee(C.dep, "Déposés", fmtN(l.deposes)) + rangee(C.vendus, "Vendus", ventesTxt(l)) + (x.f && x.f.exclus != null ? rangee(null, "Sorties sans vente", fmtN(x.f.exclus)) : "")
          + rangee(null, "Écoulement", l.deposes >= 20 ? pctTxt(x.v / l.deposes) : VIDE) + rangee(null, "Or vendu", montant(l.valeur)) + rangee(null, "Expirés", fmtN(l.expires)) + noteJour(jours[i]);
      } });
    apres.forEach((f) => f());
  }

  // --------------------------------------------------------------------- artisanat
  /* Filtre de métier : « mes » (les métiers mémorisés), « tous », un identifiant, ou plusieurs séparés par un tiret (164-186).
     Sans paramètre, mes métiers s'ils existent. `ids` : les métiers retenus, vide quand tous le sont. */
  function choixMetier(param, presents) {
    const mes = mesMetiers.filter((m) => presents.has(m));
    const choix = param === "tous" ? "" : param === "mes" || !param ? (mes.length ? "mes" : "") : param;
    const ids = choix === "mes" ? mes : choix ? [...new Set(choix.split(/[-,]/))].filter((m) => presents.has(m)) : [];
    return { mes, choix, ids, garde: (m) => !choix || ids.includes(String(m)) };
  }
  /* Onglet Artisanat : réglages rares ouverts ou repliés, retour aux tuiles après « voir les N », et nombre de recettes
     montrées par niveau de difficulté quand la liste est groupée. Le panneau « Réglages » reste ouvert tant que le
     lecteur y règle quelque chose ; il se replie dès qu'il agit au-dessus de la liste (métier, tuile, tri, état, filtre)
     et à chaque arrivée sur l'onglet (04/12/2026, retour d'usage de CB4-EXP : ouvert, il repoussait la première recette
     de 655 à 1 004 px sur un téléphone, le temps de toute la visite). */
  let arOuvert = false, arDefile = false, amX = 0;
  const PAR_NIVEAU = 5;
  const optionsMetier = (liste, cm) => (cm.mes.length ? `<option value="mes"${cm.choix === "mes" ? " selected" : ""}>Mes métiers (${esc(cm.mes.map(metierFr).join(", "))})</option>` : "")
    + `<option value="${cm.mes.length ? "tous" : ""}"${cm.choix === "" ? " selected" : ""}>Tous</option>` + liste.map(([k, v]) => `<option value="${esc(k)}"${k === cm.choix ? " selected" : ""}>${esc(v)}</option>`).join("");
  /* Raison d'une recette non chiffrable, en clair. */
  const RAISONS = { jamais_vu: "produit jamais vu à l'hôtel des ventes", sans_vente: "aucune vente du produit en 7 jours", composant: "composant sans prix", sans_annonce: "aucune annonce du produit en ce moment" };
  const ETATS = [["coup", "Valent le coup"], ["rentable", "Rentables"], ["perte", "À perte"], ["nc", "Non chiffrables"], ["toutes", "Toutes"]];
  const etqFragile = (x) => x.fragile ? `<span class="etq-f" title="${x.marge7 > 0 ? "Rentable au prix vendu des 7 jours (la médiane vendue), à perte au moins cher en vente du moment (le plancher)" : "À perte au prix vendu des 7 jours (la médiane vendue), rentable au moins cher en vente du moment (le plancher)"}">fragile</span>` : "";
  /* Revente « au plancher du moment » plafonnée (25/11/2026, fiche du Chaperon terrestre en soie) : quand le plancher dépasse
     plancher_max fois la médiane vendue des 7 jours, la marge « au plancher du moment » est calculée à ce plafond et non au
     plancher affiché. La fiche d'un objet et la page de sa recette le disent, comme l'étiquette « plafonné » de l'artisanat. */
  /* Fiche d'un plan (patron, formule, schéma, recette) : « Rentable à fabriquer ? » (02/12/2026, demande d'Emmanuel sur la
     fiche du Patron : armure de l'aube : détailler les matériaux de la fabrication et montrer bien visibles son coût et le
     prix de vente du produit à l'hôtel des ventes). Les chiffres sont ceux de l'onglet Artisanat et de la page de la
     recette (data/artisanat.json, remise chez les marchands comprise), pas un second calcul ; seul le nombre de
     fabrications qui remboursent le plan est calculé ici, au plancher du plan. Réponse : Oui (marge positive), Fragile
     (la médiane vendue des 7 jours et le plancher du moment ne disent pas la même chose), Non, à perte ; hors échelle,
     Non chiffrable (produit sans vente ou composant sans prix). Une marge positive sous 5 % du coût garde sa réponse
     « Oui », la phrase dit seulement qu'elle est mince : ce n'est pas un état de plus. */
  const RENTABLE = ["Oui", "Fragile", "Non, à perte"], MARGE_MINCE = 0.05;
  const ICONES_R = [ICONES_V[0], '<path d="M14 7.5v8M14 19.8v.2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>', ICONES_V[2]];
  /* Recette à plusieurs pièces par fabrication (06/12/2026, remarque d'Emmanuel sur le Feu élémentaire, 3 par
     fabrication : le « donne 3 × » n'était écrit que dans la petite ligne sous le titre, et le coût d'une fabrication
     voisinait le prix d'une pièce). La pastille le dit dans le titre ; nFabrications convertit des pièces en fabrications. */
  const etqPieces = (q) => q && q !== 1 ? `<span class="etq-f" title="Une fabrication donne ${fmtN(q, 2)} pièces : le coût, la vente et la marge de cette page sont ceux d'une fabrication.">donne ${fmtN(q, 2)} par fabrication</span>` : "";
  const nFabrications = (n, q) => { const f = Math.round(10 * n / q) / 10; return `${fmtN(f, 1)} fabrication${f >= 2 ? "s" : ""}`; };
  function blocRentable(a, art, o) {
    const com = art.commission || 0, qp = a.qp || 1, comps = a.composants || [], prod = D.parId.get(a.produit);
    const chiffree = a.etat !== "non_chiffrable" && nb(a.marge), sansPrix = sansPrixDe(comps), lies = liesDe(comps);
    const niveau = !chiffree ? null : a.fragile ? 1 : a.marge > 0 ? 0 : 2;
    /* le mot du plan est celui de son nom français (« Plan : hutte de pêche » est une recette de Pêche), sinon celui du métier */
    const mot = (/^(Plan|Patron|Formule|Schéma|Recette)\s*:/.exec(o.nom) || [])[1] || motPlan(a.metier, o.en), fem = mot === "Formule" || mot === "Recette";
    const nomCourt = (i) => { const oc = D.parId.get(i); return esc(oc ? oc.nom : nomHors(art, i)); };
    const nomLong = (i) => { const oc = D.parId.get(i); return oc ? blocNom(oc, esc(oc.en)) : `<div><a class="nom" href="${WH(i)}" target="_blank" rel="noopener">${esc(nomHors(art, i))} ↗</a></div>`; };
    const produit = prod ? `<a class="nom ${qcl(prod.qual)}" href="#/objet/${prod.id}">${esc(prod.nom)}</a>` : `<a href="${WH(a.produit)}" target="_blank" rel="noopener">${esc(a.produit_nom || "objet " + a.produit)} ↗</a>`;
    const vente = nb(a.med_vendu_7j) ? qp * a.med_vendu_7j : null;
    const raison = a.raison === "composant" && sansPrix.length ? `pas de prix pour ${sansPrix.map((x) => nomCourt(x[0])).join(", ")}` : esc(RAISONS[a.raison] || "produit sans vente récente ou composant sans prix");
    const lectureSeule = !chiffree ? `Non chiffrable aujourd'hui : ${raison}.`
      : a.fragile ? (a.marge > 0 ? "Rentable à la médiane vendue des 7 jours, à perte au plancher du moment." : "À perte à la médiane vendue des 7 jours, rentable au plancher du moment.")
      : a.marge > 0 ? `Une fabrication laisse ${prixTexte(a.marge)} une fois le produit vendu${a.cout > 0 ? `, soit ${fmtN(100 * a.marge / a.cout, 1)}${NBSP}% du coût${a.marge < MARGE_MINCE * a.cout ? " : une marge mince, qu'un écart de prix efface" : ""}` : ""}.`
      : a.marge < 0 ? `Une fabrication coûte ${prixTexte(-a.marge)} de plus qu'elle ne rapporte.` : "Une fabrication ne laisse rien : la vente couvre tout juste le coût.";
    const lecture = lectureSeule + (lies.length && nb(a.cout) ? ` Le coût ne compte pas ${esc(listeLies(art, comps))} : lié quand ramassé, à obtenir soi-même.` : "");
    const preuves = [`<b>${esc(metierFr(a.metier))}</b>${a.niveau > 1 ? `, niveau ${fmtN(a.niveau)}` : ""}`, `recette <a href="#/recette/${a.spell}">${esc(a.nom_en || "recette " + a.spell)}</a>`,
      `donne ${qp !== 1 ? `<b>${fmtN(qp, 2)}</b>${NBSP}× ` : ""}${produit}`, a.vendus_j > 0 ? `<b>${fmtQ(a.vendus_j)}</b> vendus par jour` : null, etqRecharge(a.recharge_h ?? null) || null].filter(Boolean);
    const cl = !chiffree ? "" : a.marge > 0 ? " gain" : a.marge < 0 ? " perte" : "";
    const grand = (l, v, n, c = "") => `<div><div class="v-l">${l}</div><div class="v-prix${c}">${v}</div><p class="v-note">${n}</p></div>`;
    const trois = grand("Coût d'une fabrication", nb(a.cout) ? pieces(a.cout) : '<span class="nd">incomplet</span>',
        nb(a.cout) ? `${lies.length ? `hors ${esc(listeLies(art, comps))} · ` : ""}${fmtN(comps.length - lies.length)} composant${comps.length - lies.length > 1 ? "s" : ""}, ${quandCout(art)}${art.remise ? `, remise de ${art.remise}${NBSP}% chez les marchands comptée` : ""}` : raison)
      + grand("Vente d'une fabrication", vente != null ? pieces(vente) : '<span class="nd">inconnu</span>',
        vente != null ? `${qp !== 1 ? `${fmtN(qp, 2)}${NBSP}× ${prixTexte(a.med_vendu_7j)}, ` : ""}médiane vendue des 7 jours${qp === 1 && nb(a.plancher_instant) ? ` ; ${prixTexte(a.plancher_instant)} au plancher du moment` : ""}` : esc(RAISONS[a.raison] || "aucune vente récente du produit"))
      + grand("Marge nette par fabrication", chiffree ? pieces(a.marge) : '<span class="nd">non chiffrable</span>', chiffree ? `commission de ${fmtN(100 * com)}${NBSP}% déduite` : "aujourd'hui", cl);
    const prixPlan = nb(o.pl) ? o.pl : nb(o.mv7) ? o.mv7 : null;
    const nFab = chiffree && a.marge > 0 && prixPlan != null ? Math.ceil(prixPlan / a.marge) : null;
    const faits = [chiffree && nb(a.marge_instant) ? ["Marge au plancher du moment", `${pieces(a.marge_instant)}<span class="sec">produit revendu ${prixTexte(a.revente_instant)}${qp !== 1 ? " la pièce" : ""}${estPlafonne(a) ? `, revente plafonnée (plancher à ${prixTexte(a.plancher_instant)})` : ""}</span>`] : null,
      nFab != null ? [`${mot} remboursé${fem ? "e" : ""} en`, `${fmtN(nFab)} fabrication${nFab > 1 ? "s" : ""}<span class="sec">${mot.toLowerCase()} à ${prixTexte(prixPlan)}${nb(o.pl) ? ", au plancher" : ", médiane vendue des 7 jours"}</span>`] : null,
      chiffree && a.marge > 0 && nb(a.marche_j) ? ["Taille du marché", `${montant(a.marche_j)}<span class="sec">par jour, à partager entre tous les vendeurs${a.recharge_h != null ? ` ; ${esc(cadenceRecharge(a.recharge_h))} et par personnage` : ""}</span>`] : null].filter(Boolean);
    const lignes = comps.map(([i, q, pu, src], k) => `<tr${D.parId.has(i) ? ` data-lien="#/objet/${i}"` : ""}><td class="c-objet"><div class="obj">${nomLong(i)}</div></td><td class="c-a num" data-m="×">${fmtN(q, 2)}</td><td class="c-b num" data-m="à">${pu != null ? pieces(pu) : `<span class="nd">${src === "lie" ? "à obtenir" : "pas de prix"}</span>`}</td><td class="c-c">${pu != null ? sourceComp(art, i, src, comps[k]) : src === "lie" ? "lié quand ramassé" : VIDE}</td><td class="c-tete num">${pu != null ? pieces(pu * q) : VIDE}</td></tr>`).join("");
    return `<div class="fab-plan"><section class="verdict fab" aria-label="Rentabilité de la fabrication">
        <div class="v-g"><div class="v-q">Rentable à fabriquer ? ${aide("artisanat")}</div>
          <div class="v-rep ${niveau == null ? "nc" : "n" + niveau}">${niveau == null ? "Non chiffrable" : `<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".7"/>${ICONES_R[niveau]}</svg>${RENTABLE[niveau]}`}</div>
          ${niveau == null ? "" : `<ol class="v-echelle" aria-label="Échelle de la rentabilité">${RENTABLE.map((v, i) => `<li class="${i === niveau ? `actif n${i}` : ""}"${i === niveau ? ' aria-current="true"' : ""}>${v}</li>`).join("")}</ol>`}
          <p class="v-note">${lecture}</p>
          <ul class="v-preuve">${preuves.map((x) => `<li>${x}</li>`).join("")}</ul></div>
        <div class="v-d"><div class="fab-3">${trois}</div>${faits.length ? `<dl class="v-faits">${faits.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</div>
      </section>
      <div class="g-tete"><h2>Composants d'une fabrication</h2></div>
      <div class="liste-cadre"><table class="liste">${entetes([{ t: "Composant" }, { t: "Quantité", num: true }, { t: "Prix unitaire", num: true }, { t: "Source" }, { t: "Coût", num: true }])}<tbody>
        ${lignes || ligneRien("Aucun composant connu.")}</tbody></table></div>
      ${aMarchand(art, comps) ? `<p class="remise-l"><span class="puces-l">Ma remise chez les marchands ${aide("remise")}</span>${choixRemise()}</p>` : ""}</div>`;
  }
  const estPlafonne = (a) => !!a && nb(a.revente_instant) && nb(a.plancher_instant) && a.revente_instant < a.plancher_instant;
  const mentionPlafond = (a, max) => estPlafonne(a) ? ` <span class="etq-f" title="Le plancher du moment dépasse ${fmtN(max ?? 1.5, 1)} fois la médiane vendue des 7 jours : la revente retenue est plafonnée à ce niveau">plafonné</span> <span class="nd">(revente comptée ${prixTexte(a.revente_instant)}, et non le plancher de ${prixTexte(a.plancher_instant)})</span>` : "";
  /* Onglet Artisanat, refondu le 03/12/2026 (demande d'Emmanuel : « identifier par métier ce qui est rentable à craft par
     ordre de difficulté », et simplifier l'accès aux informations). De haut en bas : les métiers en puces (les vôtres
     d'abord), cinq tuiles de difficulté, une ligne de tri et de filtre, les réglages rares repliés, puis la liste,
     groupée par niveau de difficulté quand le tri est « Difficulté » (PAR_NIVEAU recettes par niveau, « voir les N »
     ouvre le niveau), à plat pour les autres tris. Mesuré avant la refonte sur un écran de 1 024 × 768 : 45 commandes
     et la première recette à 963 px, sous l'écran. Sans data/etoiles.json, ni tuiles ni groupes : la liste à plat. */
  async function vueArtisanat(p, vivant) {
    const vue = $("#vue");
    if (!$("#a-reglages")) arOuvert = false; /* arrivée sur l'onglet (aucun panneau à l'écran) : réglages repliés */
    titre("Artisanat");
    vue.innerHTML = '<div class="titre-page"><h1>Ce qui est rentable à fabriquer</h1></div><p class="attente">Chargement…</p>';
    const doc = avecRemise(await charger("data/artisanat.json"));
    if (!vivant()) return;
    /* Deux lectures de la revente : la médiane vendue des 7 jours (la référence) ou le plancher du moment, l'annonce la moins
       chère au dernier relevé. Une recette non chiffrable sur 7 jours le reste au plancher du moment : sans vente connue,
       une annonce ne dit pas que le produit se vend. */
    const moment = p.get("prix") === "moment", E = D.etoiles;
    const Ltout = tab(doc.colonnes, doc.lignes).map((r) => {
      const nc7 = r.etat === "non_chiffrable", marge7 = nc7 || !nb(r.marge) ? null : r.marge;
      let marge = marge7, raison = r.raison || null;
      if (moment && !nc7) { marge = nb(r.marge_instant) ? r.marge_instant : null; if (marge == null) raison = "sans_annonce"; }
      const etat = marge == null ? "nc" : marge > 0 ? "rentable" : "perte", vj = r.vendus_j || 0, note = etoilesDe(r.spell);
      const x = { spell: r.spell, metier: String(r.metier), nom: r.nom_en || "recette " + r.spell, niv: r.niveau, pid: r.produit, pnom: r.produit_nom, qp: r.qp, cout: r.cout,
        mv7: r.med_vendu_7j, plI: r.plancher_instant, revI: r.revente_instant, stI: r.stock_instant, marge7, marge, etat, raison, net: marge != null && nb(r.cout) ? r.cout + marge : null,
        renta: marge != null && r.cout > 0 ? marge / r.cout : null, vj, rh: r.recharge_h ?? null, taux: r.taux_produit ?? null, fragile: !!r.fragile,
        marche: marge == null ? null : moment ? Math.round(marge * vj / (r.qp || 1)) : (r.marche_j || 0),
        manque: sansPrixDe(r.composants).map((c) => c[0]), k: norm(r.nom_en) + " | " + norm(r.produit_nom),
        camp: r.camp ?? null, campP: campObjet(r.produit), lien: r.lien ?? null, plan: r.plan ?? null, fav: r.faveur ?? null, note, et: note ? note[0] : 0, comp: r.composants || [] };
      /* « Vaut le coup » (05/12/2026) : rentable, marge d'au moins 10 % du coût, et un marché d'au moins 5 po par jour (COUP). */
      x.coup = x.etat === "rentable" && x.renta != null && x.renta >= COUP.marge && (x.marche || 0) >= COUP.marche;
      return x;
    });
    /* Camp : les recettes dont le plan est réservé à l'autre camp restent dans la liste, grisées, sauf si le lecteur les masque. */
    const campsArt = doc.camps || {}, autreCamp = monCamp === "horde" ? "alliance" : monCamp === "alliance" ? "horde" : null;
    /* Plans en Faveur de marchand : la liste peut se réduire aux recettes dont le plan s'achète en Faveur (la page #/faveur les détaille). */
    const favSeul = p.get("faveur") === "1", Lcamp = masquerAutreCamp ? Ltout.filter((x) => !horsRec(x)) : Ltout;
    const L = favSeul ? Lcamp.filter((x) => nb(x.fav)) : Lcamp;
    const metiers = Object.entries(D.meta.metiers || {}).map(([k, v]) => [k, v.fr]).filter(([k]) => L.some((x) => x.metier === k)).sort((a, b) => a[1].localeCompare(b[1], "fr"));
    const presents = new Set(L.map((x) => x.metier)), cm = choixMetier(p.get("metier") || "", presents);
    /* Métiers retenus (aucun : tous). Un paramètre qui ne désigne aucun métier connu vaut « tous ». */
    const S = cm.ids, gardeM = (m) => !S.length || S.includes(String(m));
    const memeChoix = (a, b) => a.length === b.length && a.every((m) => b.includes(m));
    const versHash = (ids) => { const t = [...ids].sort((a, b) => a - b); return !t.length ? (cm.mes.length ? "tous" : "") : memeChoix(t, cm.mes) ? "" : t.join("-"); };
    /* Tri : la difficulté d'abord quand les étoiles sont publiées (liste groupée), sinon la taille du marché. Un ancien
       lien `tri=gain` (le gain par jour d'un vendeur, retiré le 06/12/2026) mène au tri par taille du marché. */
    const TR = [...(E ? [["diff", "Difficulté, puis taille du marché"]] : []), ["marche", "Taille du marché"], ["marge", "Marge nette par fabrication"], ["renta", "Marge nette en % du coût"], ["vj", "Ventes du produit"], ["taux", "Part vendue du produit"], ["niveau", "Niveau requis"], ...(D.bis ? [["bis", "Rang au niveau 60"]] : [])];
    const fb = bisFiltre(p.get("bis"));
    const triLu = p.get("tri") === "gain" ? "marche" : p.get("tri");
    const tri = TR.some(([k]) => k === triLu) ? triLu : TR[0][0], groupe = tri === "diff", nivMax = p.get("niveau") || "";
    const etat = ETATS.some(([k]) => k === p.get("etat")) ? p.get("etat") : p.get("tous") === "1" ? "toutes" : "coup";
    /* Niveaux de difficulté retenus (aucun : tous) ; 0 désigne les recettes non classées. */
    const Dsel = new Set(E ? String(p.get("diff") || "").split(/[-,]/).filter((k) => /^[0-5]$/.test(k)).map(Number) : []);
    const versDiff = (s) => [...s].sort((a, b) => (a || 9) - (b || 9)).join("-");
    const nm = Number(nivMax) || 0;
    /* « À mon niveau » (05/12/2026) : chaque métier dont le lecteur a donné le niveau est borné à ce niveau ; les autres
       métiers ne sont pas filtrés. Coché d'office, ?moi=0 le décoche. */
    const aNiveau = mesNiveaux.size > 0, moi = aNiveau && p.get("moi") !== "0";
    const nivMoi = (x) => { const n = niveauDe(x.metier); return n == null || (x.niv || 0) <= n; };
    const vc = etat === "coup";
    /* Ce qui s'écarte de la liste d'office : le compte s'affiche sur le bloc replié des filtres. */
    const nRegl = [tri !== TR[0][0], !vc, p.get("q"), nm, favSeul, fb, moment].filter(Boolean).length;
    const resumeR =[(monCamp === "tous" ? "les deux camps" : CAMPS[monCamp]) + (masquerAutreCamp && autreCamp ? `, plans ${CAMPS[autreCamp]} masqués` : ""), `remise ${maRemise}${NBSP}%`,
      moment ? "revente au moins cher du moment" : "revente au prix vendu 7 j", nm ? `niveau ${fmtN(nm)} au plus` : "", favSeul ? "plans en Faveur seuls" : "", fb ? "rang au niveau 60 filtré" : ""].filter(Boolean).join(" · ");
    vue.innerHTML = `
      <div class="titre-page"><h1>Ce qui est rentable à fabriquer</h1>${aide("artisanat")}<p class="sous">Composants achetés ${quandCout(doc)}${doc.remise ? `, remise de ${doc.remise}${NBSP}% chez les marchands` : ""}, commission de ${fmtN(100 * doc.commission)}${NBSP}% déduite, revente ${moment ? "au moins cher en vente du moment" : "au prix vendu des 7 jours"}</p></div>
      <div class="am" id="a-metiers" role="group" aria-label="Métiers"></div>
      ${E ? `<div class="ad" id="a-diff" role="group" aria-label="Difficulté d'obtenir la recette"></div><p class="ad-pied" id="a-diff-pied"></p>` : ""}
      <div class="coches">${aNiveau ? `<label class="coche"><input type="checkbox" id="a-moi"${moi ? " checked" : ""}> À mon niveau</label>` : '<a class="lien-p" href="#/profil">Indiquer mes niveaux</a>'}<span class="compte" id="a-compte" role="status"></span></div>
      ${pli("a-filtres", `<b>Filtrer, trier, régler</b>${nRegl ? `<span class="pli-n">${fmtN(nRegl)}</span>` : ""}<span class="pli-r">${esc(ETATS.find(([k]) => k === etat)[1].toLowerCase())}</span>`, `<div class="barre">
        <label class="champ"><span>Tri</span><select id="a-tri">${TR.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ"><span>Afficher</span><select id="a-etat"></select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="a-q" value="${esc(p.get("q") || "")}" placeholder="recette ou produit"></label>
      </div>
      <details class="ar" id="a-reglages"${arOuvert ? " open" : ""}><summary><b>Réglages</b><span class="ar-r">${esc(resumeR)}</span></summary><div class="ar-c">
        <label class="champ"><span>Niveau au plus</span><input type="number" id="a-niv" min="1" max="300" step="5" value="${esc(nivMax)}" placeholder="300"></label>
        ${D.bis ? `<label class="champ"><span>Rang au niveau 60</span><select id="a-bis">${optionsBis(fb)}</select></label>` : ""}
        <div class="puces serre" role="group" aria-label="Prix de revente"><span class="puces-l">Revente ${aide("lecture")}</span>
          <button type="button" class="puce" data-prix="" aria-pressed="${!moment}">prix vendu 7 j</button><button type="button" class="puce" data-prix="moment" aria-pressed="${moment}">moins cher du moment</button></div>
        <div class="puces serre" role="group" aria-label="Recettes accessibles à"><span class="puces-l">Mon camp ${aide("camp")}</span>
          ${[["horde", "Horde"], ["alliance", "Alliance"], ["tous", "les deux"]].map(([k, v]) => `<button type="button" class="puce" data-camp="${k}" aria-pressed="${k === monCamp}">${v}</button>`).join("")}
          ${autreCamp ? `<button type="button" class="puce" id="a-masque" aria-pressed="${masquerAutreCamp}" title="Masquer les recettes dont le plan n'est accessible qu'à ${CAMPS_DE[autreCamp]}, ou dont le produit lui est réservé">masquer les plans ${CAMPS[autreCamp]} <span class="puce-n" id="a-nhors"></span></button>` : ""}</div>
        <div class="puces serre" role="group" aria-label="Votre remise chez les marchands"><span class="puces-l">Ma remise chez les marchands ${aide("remise")}</span>
          ${REMISES.map((k) => `<button type="button" class="puce" data-remise="${k}" aria-pressed="${k === maRemise}">${k}${NBSP}%</button>`).join("")}</div>
        <div class="puces serre" role="group" aria-label="Plans en Faveur de marchand"><button type="button" class="puce" id="a-fav" aria-pressed="${favSeul}" title="Ne garder que les recettes dont le plan s'achète en Faveur de marchand, la monnaie des caisses détournées">plans en Faveur <span class="puce-n">${fmtN(Lcamp.filter((x) => nb(x.fav)).length)}</span></button><a class="fv-lien" href="#/faveur">ce que la Faveur achète</a></div>
      </div></details>`, !!p.get("q") || arOuvert)}
      <div class="liste-cadre"><table class="liste art">${entetes([{ t: "Recette" }, { t: "Coût et revente", aide: "coutRevente" }, { t: "Marge nette", num: true, tri: "marge", alt: { tri: "renta", t: "en" + NBSP + "%", titre: "Classer par marge nette en pourcentage du coût de fabrication" } }, { t: "Demande", tri: "vj", aide: "ecoulement" }, { t: "Taille du marché par jour", num: true, tri: "marche", aide: "artisanat" }], tri)}<tbody id="a-corps"></tbody></table></div>
      <div class="centre" id="a-plus"></div>`;
    const triDe = (t) => majHash({ tri: t === TR[0][0] ? "" : t });
    $("#a-tri").addEventListener("change", (e) => triDe(e.target.value));
    $("#a-niv").addEventListener("change", (e) => majHash({ niveau: e.target.value }));
    if ($("#a-moi")) $("#a-moi").addEventListener("change", (e) => majHash({ moi: e.target.checked ? "" : "0" }));
    if ($("#a-bis")) $("#a-bis").addEventListener("change", (e) => majHash({ bis: e.target.value }));
    $("#a-reglages").addEventListener("toggle", (e) => { arOuvert = e.currentTarget.open; });
    /* Hors du panneau, au-dessus de la liste (métier, tuile, tri, état, filtre) : il se replie. En phase de capture, donc
       avant le gestionnaire de la commande et avant que la vue ne se redessine ; le bouton d'aide « ? » ne compte pas. */
    const fermeR = (e) => { if (e.target.closest && e.target.closest(".aide")) return; arOuvert = false; const d = $("#a-reglages"); if (d && d.open) d.open = false; };
    for (const [sel, ev] of [["#a-metiers", "click"], ["#a-diff", "click"], ["#a-diff-pied", "click"], [".barre", "change"], [".barre", "input"]]) { const c = vue.querySelector(sel); if (c) c.addEventListener(ev, fermeR, true); }
    vue.querySelectorAll("[data-prix]").forEach((b) => b.addEventListener("click", () => majHash({ prix: b.dataset.prix })));
    vue.querySelectorAll("[data-camp]").forEach((b) => b.addEventListener("click", () => { monCamp = b.dataset.camp; noterCamp(); router(); }));
    if ($("#a-masque")) $("#a-masque").addEventListener("click", () => { masquerAutreCamp = !masquerAutreCamp; noterCamp(); router(); });
    $("#a-fav").addEventListener("click", () => majHash({ faveur: favSeul ? "" : "1" }));
    D.surTri = triDe;
    let filtre = p.get("q") || "", limite = 200;
    /* Comparaisons qui rangent les recettes non chiffrables (valeur absente) après toutes les autres. */
    const desc = (k) => (a, b) => ((b[k] ?? -1e18) - (a[k] ?? -1e18)) || ((b.marche ?? -1e18) - (a.marche ?? -1e18)) || ((a.niv || 999) - (b.niv || 999));
    const cmp = { diff: desc("marche"), marche: desc("marche"), renta: desc("renta"), marge: desc("marge"), vj: desc("vj"), taux: desc("taux"),
      niveau: (a, b) => ((a.niv || 999) - (b.niv || 999)) || ((b.marche ?? -1e18) - (a.marche ?? -1e18)),
      bis: (a, b) => (bisRang(a.pid, fb) - bisRang(b.pid, fb)) || ((b.marche ?? -1e18) - (a.marche ?? -1e18)) }[tri];
    const auNiveau = L.filter((x) => (!nm || (x.niv || 0) <= nm) && (!moi || nivMoi(x)) && (!fb || bisDe(x.pid, fb).length));
    /* Les métiers : une puce par métier, les vôtres d'abord, avec le nombre de ses recettes rentables. Un clic retient un
       métier, un second le retire ; le choix peut se mémoriser comme « mes métiers ». L'attribut est data-am et non
       data-metier : le gestionnaire global des puces .puce[data-metier] (page Favoris) mémorise le métier au clic. */
    const parMetier = metiers.map(([k, v]) => { const l = auNiveau.filter((x) => x.metier === k && !horsRec(x)); return { k, v, c: l.filter((x) => x.coup).length, r: l.filter((x) => x.etat === "rentable").length, p: l.filter((x) => x.etat === "perte").length, n: l.filter((x) => x.etat === "nc").length }; })
      .filter((m) => m.r + m.p + m.n);
    const miens = parMetier.filter((m) => cm.mes.includes(m.k)), estMes = S.length > 0 && memeChoix(S, cm.mes);
    const nomsMes = cm.mes.map(metierFr).sort((a, b) => a.localeCompare(b, "fr")).join(", ");
    $("#a-metiers").innerHTML = ([...miens, ...parMetier.filter((m) => !cm.mes.includes(m.k))].map((m, i) =>
      `${i === miens.length && miens.length ? '<span class="am-sep" aria-hidden="true"></span>' : ""}<button type="button" class="puce" data-am="${esc(m.k)}" aria-pressed="${S.includes(m.k)}" title="${esc(m.v)} : ${fmtN(m.c)} valent le coup, ${fmtN(m.r)} rentables, ${fmtN(m.p)} à perte, ${fmtN(m.n)} non chiffrables">${esc(m.v)} <span class="puce-n">${fmtN(vc ? m.c : m.r)}</span></button>`).join("")
      || '<span class="am-etat">Aucune recette à ce niveau.</span>')
      + (S.length ? '<button type="button" class="puce am-a" id="a-tous">Tous les métiers</button>' : "")
      + (cm.mes.length && !estMes ? `<button type="button" class="puce am-a" id="a-mes" title="Revenir à vos métiers mémorisés : ${esc(nomsMes)}">Mes métiers</button>` : "")
      + (S.length && !estMes ? '<button type="button" class="puce am-a" id="a-memo" title="Ce choix sera appliqué d\'office à l\'ouverture d\'Artisanat et de Farm. Il reste dans ce navigateur : rien n\'est envoyé.">Mémoriser comme mes métiers</button>' : "")
      + (estMes ? '<span class="am-etat">Vos métiers mémorisés sont appliqués.</span>' : "") + aide("vueGlobale");
    /* Sur téléphone la rangée des métiers défile : la remettre où le lecteur l'a laissée, et y amener le métier retenu
       s'il est hors de vue (05/12/2026 : après un choix, la puce choisie repartait hors de l'écran). */
    { const am = $("#a-metiers"), pr = am.querySelector('[aria-pressed="true"]'); am.scrollLeft = amX; amX = 0;
      if (pr && am.scrollWidth > am.clientWidth) { const ra = am.getBoundingClientRect(), rb = pr.getBoundingClientRect(); if (rb.left < ra.left || rb.right > ra.right) am.scrollLeft += rb.left - ra.left - 14; } }
    $("#a-metiers").querySelectorAll("[data-am]").forEach((b) => b.addEventListener("click", () => {
      amX = $("#a-metiers").scrollLeft;
      const s = new Set(S); if (s.has(b.dataset.am)) s.delete(b.dataset.am); else s.add(b.dataset.am);
      majHash({ metier: versHash(s) });
    }));
    if ($("#a-tous")) $("#a-tous").addEventListener("click", () => majHash({ metier: cm.mes.length ? "tous" : "" }));
    if ($("#a-mes")) $("#a-mes").addEventListener("click", () => majHash({ metier: "" }));
    if ($("#a-memo")) $("#a-memo").addEventListener("click", () => {
      mesMetiers = [...mesMetiers.filter((m) => !presents.has(m)), ...S]; boite.ecrire("hv-metiers", mesMetiers);
      if (p.get("metier")) majHash({ metier: "" }); else router();
    });
    const duMetier = auNiveau.filter((x) => gardeM(x.metier));
    /* Les cinq niveaux de difficulté, pour les métiers retenus : recettes rentables sur recettes chiffrées, et somme des
       tailles de marché de ces rentables. Un clic ne garde que ce niveau, un second le retire. Comme les
       puces de métier, les tuiles laissent de côté les recettes grisées (hors de portée du camp du lecteur, horsRec) :
       ce n'est pas une recette rentable pour lui. La liste les garde, après les autres (04/12/2026). */
    if (E) {
      $("#a-diff").innerHTML = [1, 2, 3, 4, 5].map((e) => {
        const l = duMetier.filter((x) => x.et === e && !horsRec(x)), ch = l.filter((x) => x.etat !== "nc").length, re = l.filter((x) => vc ? x.coup : x.etat === "rentable"), g = re.reduce((s, x) => s + (x.marche || 0), 0);
        return `<button type="button" class="ad-t${l.length ? "" : " vide"}" data-diff="${e}" aria-pressed="${Dsel.has(e)}" title="${esc(diffAide(e))}">${etoilesHtml(e)}<span class="ad-n">${esc(DIFF_LIB[e])}</span><span class="ad-c"><b>${fmtN(re.length)}</b><span> ${vc ? (re.length > 1 ? "valent le coup" : "vaut le coup") : "rentable" + (re.length > 1 ? "s" : "")} sur ${fmtN(ch)}</span></span><span class="ad-g">${re.length ? `marché ${montant(g)} par jour` : NBSP}</span></button>`;
      }).join("");
      const l0 = duMetier.filter((x) => x.et === 0 && !horsRec(x)), c0 = l0.filter((x) => x.etat !== "nc").length, r0 = l0.filter((x) => x.etat === "rentable").length;
      $("#a-diff-pied").innerHTML = `<span>Difficulté d'obtenir la recette ${aide("etoiles")}</span>`
        + (l0.length ? `<button type="button" class="puce" data-diff="0" aria-pressed="${Dsel.has(0)}" title="${esc(diffAide(0))}">non classées <span class="puce-n">${fmtN(r0)} rentable${r0 > 1 ? "s" : ""} sur ${fmtN(c0)}</span></button>` : "")
        + (Dsel.size ? '<button type="button" class="puce" id="a-diff-tous">Tous les niveaux</button>' : "");
      vue.querySelectorAll("[data-diff]").forEach((b) => b.addEventListener("click", () => {
        const s = new Set(Dsel), e = Number(b.dataset.diff); if (s.has(e)) s.delete(e); else s.add(e);
        majHash({ diff: versDiff(s) });
      }));
      if ($("#a-diff-tous")) $("#a-diff-tous").addEventListener("click", () => majHash({ diff: "" }));
    }
    /* État des recettes : les comptes sont ceux de la sélection (métiers, niveau, difficulté), avant le filtre de texte. */
    const duDiff = Dsel.size ? duMetier.filter((x) => Dsel.has(x.et)) : duMetier, nEtat = (e) => e === "toutes" ? duDiff.length : e === "coup" ? duDiff.filter((x) => x.coup).length : duDiff.filter((x) => x.etat === e).length;
    if ($("#a-nhors")) $("#a-nhors").textContent = fmtN(Ltout.filter((x) => horsRec(x) && (!nm || (x.niv || 0) <= nm) && gardeM(x.metier)).length);
    $("#a-etat").innerHTML = ETATS.map(([k, v]) => `<option value="${k}"${k === etat ? " selected" : ""}>${v} (${fmtN(nEtat(k))})</option>`).join("");
    $("#a-etat").addEventListener("change", (e) => majHash({ etat: e.target.value === "coup" ? "" : e.target.value, tous: "" }));
    const nomObjet = (i) => nomComp(doc, i);
    /* Une recette : sous le nom, le chemin pour l'apprendre ; ses étoiles aussi quand la liste n'est pas groupée. */
    const ligne = (x) => {
      const hc = horsRec(x) ? " hc" : "";
      const pr = D.parId.get(x.pid), plaf = moment && x.etat !== "nc" && nb(x.revI) && nb(x.plI) && x.revI < x.plI;
      const chemin = x.note ? `<span class="ch">${groupe ? "" : etoilesHtml(x.et)}${cheminCourt(x.note, x.metier)}${x.note[1] === "non_relevee" ? " " + AVJ : ""}</span>` : "";
      const tete = `<td class="c-objet"><div class="obj"><div><div class="nom-l"><a class="nom ${qcl(pr && pr.qual)}" href="#/recette/${x.spell}">${esc(x.pnom || x.nom)}</a>${etqCamp(campVu(x.camp, x.spell), x.metier, x.lien, campsArt[x.plan])}${etqCampObj(x.pid, true)}${x.note && x.note[1] === "faveur" ? "" : etqFaveur(x.fav)}${etqRecharge(x.rh)}${etqFragile(x)}${etqLies(doc, x.comp)}${plaf ? `<span class="etq-f" title="Le plancher du moment dépasse ${fmtN(doc.plancher_max ?? 1.5, 1)} fois la médiane vendue des 7 jours : la revente retenue est plafonnée à ce niveau">plafonné</span>` : ""}</div><span class="en">${esc(x.nom)}${x.qp !== 1 ? ` · ${fmtN(x.qp, 2)} par fabrication` : ""} · ${esc(metierFr(x.metier))}${x.niv ? " " + fmtN(x.niv) : ""}${etqBis(x.pid, fb)}</span>${chemin}${x.comp.length ? `<button type="button" class="lc-b" data-courses="${x.spell}" aria-expanded="false">composants</button>` : ""}</div></div></td>`;
      const demande = x.vj > 0 ? `<div class="dem"><b>${fmtQ(x.vj)}</b><span>${NBSP}par jour</span></div>${jauge(x.taux)}` : `<span class="nd">${VIDE}</span>`;
      if (x.etat === "nc") {
        const raison = x.raison === "composant" ? `composant sans prix : ${x.manque.map(nomObjet).join(", ")}` : RAISONS[x.raison] || "non chiffrable";
        return `<tr data-lien="#/recette/${x.spell}" class="nc${hc}">${tete}
          <td class="c-a"><div class="cr"><span class="cr-l">Coût</span><span class="cr-b">${nb(x.cout) ? '<i class="cr-c" style="width:100%"></i>' : ""}</span><span class="cr-v">${nb(x.cout) ? pieces(x.cout) : '<span class="nd">incomplet</span>'}</span></div>
            <div class="cr"><span class="cr-l">Revente</span><span class="cr-b"></span><span class="cr-v nd">inconnue</span></div></td>
          <td class="c-b"><span class="nc-r">${esc(raison)}</span></td>
          <td class="c-c">${demande}</td>
          <td class="c-tete num"><span class="nd">non chiffrable</span></td></tr>`;
      }
      /* Coût et revente nette à la même échelle : la plus longue des deux barres fait toute la largeur. */
      const ech = Math.max(x.cout || 0, x.net || 0, 1), lc = Math.max(2, Math.round(100 * (x.cout || 0) / ech)), lr = Math.max(2, Math.round(100 * Math.max(0, x.net || 0) / ech));
      const parFab = x.qp !== 1 ? `, ${fmtN(x.qp, 2)} par fabrication` : "";
      const brut = moment ? (nb(x.plI) ? `Annonce la moins chère au dernier relevé : ${prixTexte(x.plI)}${parFab}${nb(x.stI) ? `, ${fmtN(x.stI)} en vente` : ""}${plaf ? ` ; revente retenue : ${prixTexte(x.revI)}, plafonnée à ${fmtN(doc.plancher_max ?? 1.5, 1)} fois la médiane vendue des 7 jours` : ""}, commission déduite` : "")
        : (nb(x.mv7) ? `Médiane vendue des 7 jours : ${prixTexte(x.mv7)}${parFab}, commission déduite` : "");
      return `<tr data-lien="#/recette/${x.spell}" class="${x.marge < 0 ? "negatif" : ""}${hc}">${tete}
        <td class="c-a"><div class="cr" title="Composants d'une fabrication, ${quandCout(doc)}"><span class="cr-l">Coût</span><span class="cr-b"><i class="cr-c" style="width:${lc}%"></i></span><span class="cr-v">${pieces(x.cout)}</span></div>
          <div class="cr" title="${esc(brut)}"><span class="cr-l">Revente</span><span class="cr-b"><i class="cr-r${x.marge < 0 ? " perte" : ""}" style="width:${lr}%"></i></span><span class="cr-v">${pieces(x.net)}</span></div></td>
        <td class="c-tete num" data-m="marge">${pieces(x.marge)}<span class="renta">${variation(x.renta, null, "Rentabilité : marge nette rapportée au coût de fabrication")}</span></td>
        <td class="c-c">${demande}</td>
        <td class="c-b num" data-m="marché">${montant(x.marche)}<span class="u">${NBSP}/j</span>${x.rh != null ? `<span class="sec">${cadenceRecharge(x.rh)}</span>` : x.qp && x.qp !== 1 ? `<span class="sec">pour ${nFabrications(x.vj, x.qp)}</span>` : ""}</td></tr>`;
    };
    /* La liste de courses d'une recette, dépliée sous sa ligne : ce qu'il faut pour une fabrication, au prix du jour. */
    const courses = (x) => `<tr class="lc"><td colspan="5"><ul class="lc-l">${x.comp.map(([i, q, pu, src]) => `<li><span class="lc-q">${fmtN(q, 2)}${NBSP}×</span><span class="lc-n">${D.parId.has(i) ? `<a href="#/objet/${i}">${esc(nomObjet(i))}</a>` : esc(nomObjet(i))}${pu != null ? `<span class="sec">${prixTexte(pu)} l'unité, ${src === "marchand" ? "au marchand" : "à l'hôtel des ventes"}</span>` : src === "lie" ? '<span class="sec">lié quand ramassé : ne s\'achète pas, à obtenir soi-même</span>' : ""}</span><span class="lc-p">${pu != null ? pieces(Math.round(pu * q)) : `<span class="nd">${src === "lie" ? "à obtenir" : "pas de prix"}</span>`}</span></li>`).join("")}</ul>
      <p class="lc-t">Une fabrication : <b>${nb(x.cout) ? prixTexte(x.cout) : "coût incomplet"}</b> de composants${x.qp !== 1 ? `, pour ${fmtN(x.qp, 2)} pièces` : ""}. <a href="#/recette/${x.spell}">La recette en détail</a></p></td></tr>`;
    const parSpell = new Map(Ltout.map((x) => [String(x.spell), x]));
    $("#a-corps").addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest("[data-courses]");
      if (!b) return;
      const tr = b.closest("tr"), suite = tr.nextElementSibling, ouvert = suite && suite.classList.contains("lc");
      if (ouvert) suite.remove(); else { const x = parSpell.get(b.dataset.courses); if (x) tr.insertAdjacentHTML("afterend", courses(x)); }
      b.setAttribute("aria-expanded", String(!ouvert));
    });
    const rendre = () => {
      const fq = norm(filtre.trim());
      const sel = duDiff.filter((x) => (etat === "toutes" || (vc ? x.coup : x.etat === etat)) && (!fq || x.k.includes(fq)));
      const total = sel.length, nHors = sel.filter((x) => horsRec(x)).length;
      let html = "", reste = 0, montrees = 0;
      if (groupe) {
        /* Un groupe par niveau de difficulté, du plus simple au plus rare, les non classées en dernier ; dans un groupe,
           la taille du marché d'abord, les recettes grisées (hors de portée du camp) après les autres. Un seul niveau à
           l'écran : toutes ses recettes (200 d'abord). */
        const niveaux = [1, 2, 3, 4, 5, 0].filter((e) => sel.some((x) => x.et === e)), seul = niveaux.length === 1;
        for (const e of niveaux) {
          const l = sel.filter((x) => x.et === e).sort((a, b) => (Number(!!horsRec(a)) - Number(!!horsRec(b))) || cmp(a, b)), n = Math.min(l.length, seul ? limite : PAR_NIVEAU);
          if (seul) reste = l.length - n;
          montrees += n;
          html += `<tr class="grp"><td colspan="5"><div class="grp-l"><span class="grp-t">${e ? etoilesHtml(e) : ""}<b>${esc(DIFF_LIB[e])}</b><span class="grp-n">${fmtN(l.length)} recette${l.length > 1 ? "s" : ""}</span></span>${l.length > n && !seul ? `<button type="button" class="puce" data-voir="${e}">voir les ${fmtN(l.length)}</button>` : ""}</div></td></tr>` + l.slice(0, n).map(ligne).join("");
        }
      } else {
        /* À plat aussi, les recettes grisées passent après les autres : une recette hors de portée ne prend pas la tête. */
        sel.sort((a, b) => (Number(!!horsRec(a)) - Number(!!horsRec(b))) || cmp(a, b)); montrees = Math.min(total, limite); reste = total - montrees;
        html = sel.slice(0, limite).map(ligne).join("");
      }
      /* Rien ne vaut le coup : le dire, et ouvrir la liste des recettes simplement rentables. */
      $("#a-corps").innerHTML = html || (vc && !fq ? `<tr><td colspan="5" class="rien">Rien ne vaut le coup ici aujourd'hui (au moins ${fmtN(100 * COUP.marge)}${NBSP}% de marge et un marché de ${prixTexte(COUP.marche)} par jour). <button type="button" class="lien-b" id="a-rentables">Voir les recettes rentables</button></td></tr>` : ligneRien("Aucune recette ne correspond."));
      if ($("#a-rentables")) $("#a-rentables").addEventListener("click", () => majHash({ etat: "rentable", tous: "" }));
      $("#a-corps").querySelectorAll("[data-voir]").forEach((b) => b.addEventListener("click", () => { arDefile = true; majHash({ diff: b.dataset.voir }); }));
      $("#a-compte").textContent = (S.length ? (S.length > 3 ? `${fmtN(S.length)} métiers` : S.map(metierFr).sort((a, b) => a.localeCompare(b, "fr")).join(", ")) + " : " : "") + (montrees < total ? `${fmtN(montrees)} affichées sur ${fmtN(total)} recettes` : `${fmtN(total)} recette${total > 1 ? "s" : ""}`)
        + (nHors ? `, dont ${fmtN(nHors)} grisée${nHors > 1 ? "s" : ""} : plan ou produit réservé à ${CAMPS_DE[autreCamp]}` : "");
      $("#a-plus").innerHTML = reste > 0 ? `<button type="button" class="bouton" id="a-encore">Afficher la suite (${fmtN(reste)} de plus)</button>` : "";
      const b = $("#a-encore"); if (b) b.addEventListener("click", () => { limite += 200; rendre(); });
    };
    rendre();
    $("#a-q").addEventListener("input", (e) => { filtre = e.target.value; limite = 200; noterParam("q", filtre.trim()); rendre(); });
    /* Après « voir les N » : la page revient aux tuiles, sous l'en-tête fixe, pour montrer le niveau ouvert depuis son début. */
    if (arDefile) { arDefile = false; const c = $("#a-diff"); if (c) window.scrollTo(0, Math.max(0, c.getBoundingClientRect().top + window.scrollY - 96)); }
  }

  // ----------------------------------------------------------------------- recette
  async function vueRecette(spell, vivant) {
    const vue = $("#vue"), retour = '<a class="retour" href="#/artisanat">← Artisanat</a>';
    if (!Number.isFinite(spell)) spell = "inconnue";
    titre("Recette");
    vue.innerHTML = `${retour}<div class="titre-page"><h1>Recette ${esc(spell)}</h1></div><p class="attente">Chargement…</p>`;
    const [rec, artBrut, AP] = await Promise.all([charger("data/recettes.json"), charger("data/artisanat.json"), chargerFacultatif("data/apprendre.json")]);
    const art = avecRemise(artBrut);
    if (!vivant()) return;
    const brut = rec.recettes && rec.recettes[String(spell)];
    if (!brut) { vue.innerHTML = `${retour}<div class="titre-page"><h1>Recette ${esc(spell)}</h1></div><p class="attente">Recette inconnue de l'export SkillUp, ou sans produit.</p>`; return; }
    const r = tab(rec.colonnes, [brut])[0], composants = r.composants || [], produit = r.produit || [null, 1], qp = produit[1] || 1, nom = r.nom_en || "recette " + spell;
    const ia = art.colonnes.indexOf("spell"), a = tab(art.colonnes, art.lignes.filter((l) => l[ia] === spell))[0] || null, prod = D.parId.get(produit[0]);
    /* Titre en français (05/12/2026) : le nom du produit, comme dans la liste de l'Artisanat ; le nom anglais de la
       recette suit dans la ligne du dessous. */
    const nomFr = prod && prod.nom && !/^Objet \d+$/.test(prod.nom) ? prod.nom : nom;
    titre(nomFr);
    const compInfo = new Map((a ? a.composants || [] : []).filter((x) => x[2] != null).map((x) => [x[0], x]));
    const liesR = new Set(liesDe(a && a.composants).map((x) => x[0]));
    const chiffree = !!a && a.etat !== "non_chiffrable";
    const fragile = chiffree && a.fragile ? etqFragile({ fragile: true, marge7: a.marge }) : "";
    const infoCamp = a && a.plan != null ? (art.camps || {})[a.plan] : null;
    const pourquoi = !a ? "" : a.raison === "jamais_vu" ? "le produit n'a jamais été vu à l'hôtel des ventes depuis le début des relevés" : a.raison === "sans_vente" ? "le produit ne s'est pas vendu sur les 7 derniers jours" : a.raison === "composant" ? "un composant n'a pas de prix" : "le produit ne s'est pas vendu sur les 7 derniers jours ou un composant n'a pas de prix";
    const ids = [produit[0], ...composants.map((x) => x[0])];
    const docs = await Promise.all(ids.map((i) => D.parId.has(i) ? chargerFacultatif(`data/objets/${i}.json`) : Promise.resolve(null)));
    if (!vivant()) return;
    const parObjet = new Map(ids.map((i, k) => [i, docs[k]]));
    const nomDe = (i) => { const o = D.parId.get(i), d = parObjet.get(i); return o ? blocNom(o, esc(o.en)) : `<div>${liesR.has(i) || !d ? `<a class="nom" href="${WH(i)}" target="_blank" rel="noopener">${esc((d && d.nom) || nomHors(art, i))} ↗</a>` : esc(d.nom || "objet " + i)}</div>`; };
    const commission = art.commission || 0;
    /* Historique de la marge : coût des composants et médiane vendue du produit, jour par jour. */
    const jours = joursFenetre("tout");
    const serieDe = (i) => { const d = parObjet.get(i); return new Map(d ? tab(d.colonnes, d.jours).map((l) => [l.jour, l]) : []); };
    const sProd = serieDe(produit[0]);
    const sComp = composants.map(([i, q]) => ({ q, s: serieDe(i), lie: liesR.has(i), marchand: compInfo.get(i) && compInfo.get(i)[3] === "marchand" ? compInfo.get(i)[2] : null }));
    const marge = [], cout = [], vendu = [], vol = [];
    for (const j of jours) {
      const lp = sProd.get(j), mv = lp && lp.vendus ? lp.med_vendu : null;
      let cc = 0, ok = true;
      for (const x of sComp) {
        if (x.lie) continue; /* lié quand ramassé : hors du coût, hier comme aujourd'hui */
        if (x.marchand != null) { cc += x.marchand * x.q; continue; }
        const l = x.s.get(j), pu = l ? ((l.annonces || 0) >= 4 && l.p25 != null ? l.p25 : l.plancher) : null;
        if (pu == null) { ok = false; break; }
        cc += pu * x.q;
      }
      cout.push(ok ? cc : null); vendu.push(mv); vol.push(lp ? (lp.vendus || 0) : 0);
      marge.push(ok && mv != null ? mv * qp * (1 - commission) - cc : null);
    }
    const tuile = (l, v, d) => `<div class="cle-t"><div class="l">${l}</div><div class="v">${v}</div><div class="d"><span>${d}</span></div></div>`;
    vue.innerHTML = `${retour}
      <div class="o-tete"><h1>${esc(nomFr)}</h1>${etqPieces(qp)}${a ? etqCamp(campVu(a.camp, spell), r.metier, a.lien, infoCamp) : ""}${etqCampObj(produit[0], true)}${a ? etqRecharge(a.recharge_h ?? null) : ""}${a ? etqFaveur(a.faveur) : ""}${fragile}${a ? etqLies(art, a.composants) : ""}</div>
      <p class="o-sous">${nomFr !== nom ? `<span lang="en">${esc(nom)}</span> · ` : ""}<b>${esc(metierFr(r.metier))}</b>${r.niveau ? ` · niveau ${fmtN(r.niveau)}` : ""} · donne ${qp !== 1 ? fmtN(qp, 2) + " × " : ""}${prod ? `<a class="nom ${qcl(prod.qual)}" href="#/objet/${prod.id}">${esc(prod.nom)}</a>` : esc("objet " + produit[0])} · <a href="${WHS(spell)}" target="_blank" rel="noopener">Wowhead ↗</a></p>
      ${a ? avisCamp({ camp: campVu(a.camp, spell), lien: a.lien, plan: a.plan, metier: r.metier, info: infoCamp }) : ""}${avisCampObj(prod || { id: produit[0], nom: "" }, true)}
      ${blocApprendre(AP ? cheminsRecette(spell, AP, r.metier, r.niveau) : [], undefined, undefined, suffixeDiff(spell, r.metier))}
      ${chiffree ? `<div class="tuiles">
        ${tuile("Coût d'une fabrication", pieces(a.cout), `${liesR.size ? `hors ${esc(listeLies(art, a.composants))} · ` : ""}composants ${quandCout(art)}${art.remise ? `, remise de ${art.remise}${NBSP}% chez les marchands` : ""}`)}
        ${tuile("Vente d'une fabrication", pieces(qp !== 1 ? Math.round(qp * a.med_vendu_7j) : a.med_vendu_7j), qp !== 1
          ? `${fmtN(qp, 2)}${NBSP}× ${prixTexte(a.med_vendu_7j)}, médiane vendue des 7 jours${nb(a.med_vendu_dernier) ? ` ; dernier jour ${prixTexte(a.med_vendu_dernier)} la pièce` : ""}`
          : `médiane vendue des 7 jours ; dernier jour ${prixTexte(a.med_vendu_dernier)}, plancher ${prixTexte(a.plancher)}`)}
        ${tuile(`Marge nette par fabrication ${aide("artisanat")}`, pieces(a.marge), `après ${fmtN(100 * commission)}${NBSP}% de commission${nb(a.marge_instant) ? ` ; au plancher du moment${estPlafonne(a) ? "" : `, ${prixTexte(a.plancher_instant)}${qp !== 1 ? " la pièce" : ""}`} : ${prixTexte(a.marge_instant)}${estPlafonne(a) ? `, revente plafonnée à ${prixTexte(a.revente_instant)}${qp !== 1 ? " la pièce" : ""} et non au plancher de ${prixTexte(a.plancher_instant)}` : ""}` : ""}`)}
        ${tuile("Produit vendu par jour", fmtQ(a.vendus_j), `${qp !== 1 ? `soit ${nFabrications(a.vendus_j || 0, qp)} ; ` : ""}${prod && nb(prod.dep) ? `${fmtQ(prod.dep)} déposés par jour${nb(prod.taux) ? `, part vendue ${pctTxt(prod.taux)}` : ""}` : "sur les 7 derniers jours"}`)}
        ${tuile("Taille du marché", montant(a.marche_j), `par jour, ${a.marge > 0 ? "à partager entre tous les vendeurs" : "à perte au prix vendu des 7 jours"}${a.fragile && nb(a.marge_instant) ? ` ; au plancher du moment : ${a.marge_instant > 0 ? `${prixTexte(Math.round(a.marge_instant * (a.vendus_j || 0) / qp))} par jour` : "à perte"}` : ""}${a.recharge_h != null ? ` ; ${cadenceRecharge(a.recharge_h)} et par personnage` : ""}`)}</div>`
        : `<p class="avis">Recette non chiffrable aujourd'hui : ${esc(pourquoi)}.${a && nb(a.cout) ? ` Coût d'une fabrication : ${prixTexte(a.cout)}${liesR.size ? `, hors ${esc(listeLies(art, a.composants))}` : ""}.` : ""}</p>`}
      ${a && liesR.size ? `<p class="avis">Hors du coût : ${mentionLies(art, a)}.</p>` : ""}
      ${prod ? blocSeVend(prod, parObjet.get(produit[0])) : ""}
      <div class="g-tete"><h2>Composants</h2></div>
      <div class="liste-cadre"><table class="liste rc-comp">${entetes([{ t: "Composant" }, { t: "Quantité", num: true }, { t: "Prix unitaire", num: true }, { t: "Source" }, { t: "Coût", num: true }])}<tbody>
        ${composants.map(([i, q]) => { const x = compInfo.get(i); return `<tr${D.parId.has(i) ? ` data-lien="#/objet/${i}"` : ""}><td class="c-objet"><div class="obj">${nomDe(i)}</div></td><td class="c-a num" data-m="×">${fmtN(q, 2)}</td><td class="c-b num" data-m="à">${x ? pieces(x[2]) : `<span class="nd">${liesR.has(i) ? "à obtenir" : "pas de prix"}</span>`}</td><td class="c-c">${x ? sourceComp(art, i, x[3], x) : liesR.has(i) ? "lié quand ramassé" : VIDE}</td><td class="c-tete num">${x ? pieces(x[2] * q) : VIDE}</td></tr>`; }).join("") || ligneRien("Aucun composant connu.")}</tbody></table></div>
      ${a && aMarchand(art, a.composants) ? `<p class="remise-l"><span class="puces-l">Ma remise chez les marchands ${aide("remise")}</span>${choixRemise()}</p>` : ""}
      <div class="g-tete" style="margin-top:18px"><h2>Marge et ventes par jour ${aide("marge")}</h2></div>
      <div class="carte"><div class="graphique" id="g-marge"></div>
        <details class="tableau-vue"><summary>Les mêmes données en tableau</summary><div class="tv-cadre"><table class="tv"><thead><tr><th scope="col">Jour</th><th scope="col">Coût</th><th scope="col">Médiane vendue</th><th scope="col">Marge nette</th><th scope="col">Vendus</th></tr></thead><tbody>
          ${jours.map((j, i) => `<tr><td>${dateCourt(j)}</td><td>${pieces(cout[i])}</td><td>${pieces(vendu[i])}</td><td>${pieces(marge[i])}</td><td>${fmtN(vol[i])}</td></tr>`).reverse().join("")}</tbody></table></div></details></div>`;
    graphiquePanneaux($("#g-marge"), { jours, titre: `Marge nette et ventes par jour de ${nom}.`, vide: "Pas assez de prix pour calculer la marge, et aucune vente du produit.",
      haut: { titre: "Marge nette par fabrication", lignes: [{ couleur: C.med, valeurs: marge }] }, bas: { titre: "Produit vendu, en unités", barres: [{ couleur: C.vendus, valeurs: vol }] },
      bande: (i) => { const j = journee(jours[i]); return j && !j.complet; },
      bulle: (i) => `<div class="t">${esc(dateFr(jours[i]))}</div>` + rangee(C.med, "Marge nette", pieces(marge[i])) + rangee(null, "Coût d'une fabrication", pieces(cout[i])) + rangee(null, "Médiane vendue", pieces(vendu[i])) + rangee(C.vendus, "Produit vendu", fmtN(vol[i])) + noteJour(jours[i]) });
  }

  // -------------------------------------------------------------------------- farm
  async function vueFarm(p, vivant) {
    const vue = $("#vue");
    titre("Ce que je ramasse");
    vue.innerHTML = '<div class="titre-page"><h1>Ce qui se ramasse</h1></div><p class="attente">Chargement…</p>';
    const doc = await charger("data/farm.json");
    if (!vivant()) return;
    const L = tab(doc.colonnes, doc.lignes).map((r) => ({ o: D.parId.get(r.id), type: r.type, metier: r.metier != null ? String(r.metier) : "", noeud: r.niveau_noeud, vj: r.vendus_j || 0, mv7: r.med_vendu_7j, pl: r.plancher, niv: r.niveau, taux: r.taux ?? null,
      nette: r.valeur_nette ?? Math.round((r.med_vendu_7j || 0) * 0.95), marche: marcheFarm(r) })).filter((x) => x.o);
    const classes = [...new Set(L.map((x) => x.o.classe).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), sx = doc.seuils || {};
    const type = p.get("type") || "", classe = p.get("classe") || "";
    const TR = [["valeur", "Valeur de l'unité"], ["marche", "Taille du marché"], ["vj", "Unités par jour"], ["taux", "Part vendue"], ["niv", "Niveau"]];
    const triLu = p.get("tri") === "gain" ? "marche" : p.get("tri"), tri = TR.some(([k]) => k === triLu) ? triLu : "valeur";
    /* le filtre de métier ne vaut que pour la récolte : il est neutralisé quand une autre source est choisie */
    const metierActif = !type || type === "recolte", cm = choixMetier(metierActif ? (p.get("metier") || "") : "tous", new Set(L.filter((x) => x.type === "recolte").map((x) => x.metier)));
    AIDES.farm[1] = `Ce que vous touchez pour chaque objet récolté, dépecé, pêché ou ramassé, net de la commission de l'hôtel des ventes, sur les 7 derniers jours. Seuls figurent les objets qui se vendent vraiment : au moins ${prixTexte(sx.valeur_min ?? 300)} l'unité, ${fmtN(sx.ventes_jour_min ?? 2)} ventes par jour et ${fmtN(100 * (sx.taux_min ?? 0.2))} % de ce qui est posté qui part. Taille du marché : la valeur nette fois les unités vendues par jour, ce que l'objet rapporte à l'ensemble des vendeurs, à partager entre eux. La chaîne ne connaît ni les zones ni les taux de butin : le lien Wowhead dit où et combien.`;
    /* Le profil (05/12/2026) : par défaut, ce que le lecteur ramasse avec ses métiers (pêche comprise), à son niveau
       quand il l'a indiqué. Les filtres sont repliés : la liste vient tout de suite. */
    const mesRam = mesMetiers.filter((m) => RAMASSE.includes(m)), parMoi = cm.choix === "mes";
    /* Le niveau requis n'est relevé que pour les filons et les plantes : le dépeçage et la pêche n'en ont pas dans
       farm.json. La case ne s'affiche que si elle filtre quelque chose, et la page dit ce qu'elle ne sait pas filtrer. */
    const sansNiv = mesRam.filter((m) => !L.some((x) => x.metier === m && nb(x.noeud))), filtrables = mesRam.filter((m) => !sansNiv.includes(m));
    const aNiveau = filtrables.some((m) => niveauDe(m) != null), moi = aNiveau && p.get("moi") !== "0";
    const nivOk = (x) => { const n = niveauDe(x.metier); return n == null || !nb(x.noeud) || x.noeud <= n; };
    const noteNiv = parMoi && sansNiv.length ? `<span class="coche-note">${esc(sansNiv.map(metierFr).sort((a, b) => a.localeCompare(b, "fr")).join(", "))} : niveau requis non relevé, tout est montré.</span>` : "";
    const nFiltres = [type, classe, cm.choix !== (cm.mes.length ? "mes" : ""), tri !== "valeur"].filter(Boolean).length;
    const nomsRam = mesRam.map(metierFr).sort((a, b) => a.localeCompare(b, "fr")).join(", ");
    vue.innerHTML = `
      <div class="titre-page"><h1>${parMoi ? "Ce que je ramasse" : "Ce qui se ramasse"}</h1>${aide("farm")}<p class="sous">${parMoi ? `${esc(nomsRam)} : ce` : "Ce"} que rapporte chaque objet, net de la commission, sur 7 jours</p></div>
      <div class="coches">${aNiveau ? `<label class="coche"><input type="checkbox" id="r-moi"${moi ? " checked" : ""}> À mon niveau${filtrables.length < mesRam.length ? ` (${esc(filtrables.filter((m) => niveauDe(m) != null).map(metierFr).join(", "))})` : ""}</label>` : !mesRam.length ? '<a class="lien-p" href="#/profil">Indiquer mes métiers</a>' : filtrables.length ? '<a class="lien-p" href="#/profil">Indiquer mes niveaux</a>' : ""}${noteNiv}</div>
      ${pli("r-filtres", `<b>Filtrer et trier</b>${nFiltres ? `<span class="pli-n">${fmtN(nFiltres)}</span>` : ""}<span class="compte" id="r-compte" role="status"></span>`, `<div class="barre">
        <label class="champ"><span>Source</span><select id="r-type"><option value="">Toutes</option>${Object.entries(TYPES_FARM).map(([k, v]) => `<option value="${k}"${k === type ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ"><span>Métier de récolte</span><select id="r-metier"${metierActif ? "" : " disabled"}>${optionsMetier([["182", "Herboristerie"], ["186", "Minage"], ["393", "Dépeçage"]], cm)}</select></label>
        <label class="champ"><span>Classe</span><select id="r-classe"><option value="">Toutes</option>${classes.map((x) => `<option value="${esc(x)}"${x === classe ? " selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
        <label class="champ"><span>Tri</span><select id="r-tri">${TR.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="r-q" value="${esc(p.get("q") || "")}" placeholder="nom français ou anglais"></label>
      </div>`, !!p.get("q"))}
      <div class="liste-cadre"><table class="liste">${entetes([{ t: "Objet" }, { t: "Valeur nette", num: true, tri: "valeur" }, { t: "Vendus par jour", num: true, tri: "vj" }, { t: "Part vendue", tri: "taux", aide: "ecoulement" }, { t: "Taille du marché par jour", num: true, tri: "marche" }], tri)}<tbody id="r-corps"></tbody></table></div>
      <div class="centre" id="r-plus"></div>`;
    $("#r-type").addEventListener("change", (e) => majHash({ type: e.target.value, metier: !e.target.value || e.target.value === "recolte" ? p.get("metier") : "" }));
    $("#r-metier").addEventListener("change", (e) => { const v = e.target.value; majHash({ metier: v === "mes" ? "" : v, type: v && v !== "mes" && v !== "tous" ? "recolte" : type }); });
    $("#r-classe").addEventListener("change", (e) => majHash({ classe: e.target.value }));
    $("#r-tri").addEventListener("change", (e) => majHash({ tri: e.target.value }));
    if ($("#r-moi")) $("#r-moi").addEventListener("change", (e) => majHash({ moi: e.target.checked ? "" : "0" }));
    D.surTri = (t) => majHash({ tri: t });
    let filtre = p.get("q") || "", limite = 200;
    const sourceTexte = (x) => x.type === "recolte" ? `${metierFr(x.metier)}${x.noeud ? ` ${x.noeud}` : ""}` : x.type === "peche" ? "Pêche" : (TYPES_FARM[x.type] || "");
    const cmp = { valeur: (a, b) => (b.nette || 0) - (a.nette || 0), marche: (a, b) => b.marche - a.marche, vj: (a, b) => b.vj - a.vj,
      taux: (a, b) => ((b.taux ?? -1) - (a.taux ?? -1)) || (b.nette - a.nette), niv: (a, b) => ((b.niv || 0) - (a.niv || 0)) || (b.nette - a.nette) }[tri];
    const rendre = () => {
      const fq = norm(filtre.trim());
      let sel = L.filter((x) => (!type || x.type === type) && (!cm.choix || (x.type === "recolte" && cm.garde(x.metier)) || (parMoi && x.type === "peche" && mesMetiers.includes("356"))) && (!moi || nivOk(x)) && (!classe || x.o.classe === classe) && (!fq || x.o.k.includes(fq)));
      sel.sort(cmp);
      const total = sel.length; sel = sel.slice(0, limite);
      $("#r-corps").innerHTML = sel.map((x) => `<tr data-lien="#/objet/${x.o.id}">
        <td class="c-objet"><div class="obj">${boutonEpingle(x.o)}${blocNom(x.o, `${esc([x.o.en, sourceTexte(x)].filter(Boolean).join(" · "))}${nb(x.niv) ? ` · objet de niveau ${x.niv}` : ""} · <a href="${WH(x.o.id)}" target="_blank" rel="noopener">Wowhead ↗</a>`)}</div></td>
        <td class="c-tete num">${pieces(x.nette)}${nb(x.pl) ? `<span class="sec">moins cher en vente ${pieces(x.pl)}</span>` : ""}</td>
        <td class="c-b num"><b>${fmtQ(x.vj)}</b><span class="u">${NBSP}/j</span></td>
        <td class="c-c">${jauge(x.taux)}</td>
        <td class="c-a num" data-m="marché">${montant(x.marche)}<span class="u">${NBSP}/j</span></td></tr>`).join("") || ligneRien("Rien ne correspond.");
      $("#r-compte").textContent = total > limite ? `${fmtN(limite)} affichés sur ${fmtN(total)} objets` : `${fmtN(total)} objet${total > 1 ? "s" : ""}`;
      $("#r-plus").innerHTML = total > limite ? `<button type="button" class="bouton" id="r-encore">Afficher la suite (${fmtN(total - limite)} de plus)</button>` : "";
      const b = $("#r-encore"); if (b) b.addEventListener("click", () => { limite += 200; rendre(); });
      majEpingles();
    };
    rendre();
    $("#r-q").addEventListener("input", (e) => { filtre = e.target.value; limite = 200; noterParam("q", filtre.trim()); rendre(); });
  }

  // ------------------------------------------------------------------------ faveur
  /* Page « Faveur de marchand » (25/11/2026, demande d'Emmanuel du 24/11 : préciser sur le site les patrons et les objets
     qui s'obtiennent en Faveur de marchand). data/faveur.json : les plans des marchands à Faveur avec leur coût, son
     équivalent en or au cours du point, la lecture de marché de la recette (celle de l'artisanat, sans second calcul) et le
     délai de remboursement du plan ; les certifications ; les autres monnaies. Les plans d'abord, groupés par métier. */
  const RAISONS_FAV = { jamais_vu: "produit jamais vu à cet hôtel des ventes", sans_vente: "aucune vente du produit en 7 jours", composant: "composant sans prix" };
  const ETATS_FAV = [["", "Tous"], ["chiffres", "Chiffrés"], ["rentables", "Rentables"]];
  async function vueFaveur(p, vivant) {
    const vue = $("#vue");
    titre("Faveur de marchand");
    vue.innerHTML = '<div class="titre-page"><h1>Ce que la Faveur de marchand achète</h1></div><p class="attente">Chargement…</p>';
    const [doc, artF] = await Promise.all([charger("data/faveur.json"), chargerFacultatif("data/artisanat.json")]);
    if (!vivant()) return;
    const R = doc.resume || {}, cours = doc.cours && nb(doc.cours.par_point) ? doc.cours : null, M = doc.marchands || {};
    /* Taille du marché de la recette qu'un plan enseigne : la colonne marche_j de l'artisanat, lue par la recette. */
    const iSp = artF ? artF.colonnes.indexOf("spell") : -1, iMa = artF ? artF.colonnes.indexOf("marche_j") : -1;
    const marcheSp = new Map(iSp >= 0 && iMa >= 0 ? artF.lignes.map((l) => [l[iSp], l[iMa]]) : []);
    const iCo = artF ? artF.colonnes.indexOf("composants") : -1, compSp = new Map(iSp >= 0 && iCo >= 0 ? artF.lignes.map((l) => [l[iSp], l[iCo]]) : []);
    const rangDe = (r) => r.etat === "rentable" || r.etat === "perte" ? 0 : r.etat === "enchantement" ? 3 : r.raison === "jamais_vu" ? 2 : 1;
    const L = tab(doc.colonnes, doc.plans).map((r) => ({ ...r, metier: String(r.metier), chiffre: r.etat === "rentable" || r.etat === "perte", rang: rangDe(r),
      marche: marcheSp.get(r.spell) ?? null, nfab: nb(r.or) && r.or > 0 && r.marge > 0 ? Math.ceil(r.or / r.marge) : null,
      titre: r.produit_nom || r.nom || "plan " + r.plan, k: norm(r.nom) + " | " + norm(r.produit_nom) }));
    /* Marchands : zone en français quand elle est connue, camp servi, grisé quand il ne sert pas le camp du lecteur. */
    const zoneM = (m) => (m.zones && m.zones.length ? m.zones : [m.zone]).filter(Boolean).map((z) => ZONES_FR[z] || z).join(" ou ");
    const campM = (m) => { const s = sertCamp(m.a, m.h); return s.a && s.h ? "" : s.a ? "Alliance" : s.h ? "Horde" : "hostile par défaut aux deux camps"; };
    const horsM = (id) => { const m = M[id]; if (!m) return false; const s = sertCamp(m.a, m.h); return (s.a || s.h) && pasPourMoi(m.a, m.h); };
    const marchandTxt = (id) => { const m = M[id]; if (!m) return esc("marchand " + id); const h = horsM(id);
      return `<span class="fv-m${h ? " hors" : ""}"${h ? ' title="Ce marchand ne sert pas votre camp (réglage « Mon camp »)"' : ""}>${lienExt(WHN(id), m.nom || "marchand " + id)} <span class="nd">(${esc([zoneM(m), campM(m)].filter(Boolean).join(", "))})</span></span>`; };
    const marchandsTxt = (ids) => [...(ids || [])].sort((a, b) => horsM(a) - horsM(b)).map(marchandTxt).join(" · ");
    const metiers = Object.entries(D.meta.metiers || {}).map(([k, v]) => [k, v.fr]).filter(([k]) => L.some((x) => x.metier === k)).sort((a, b) => a[1].localeCompare(b[1], "fr"));
    const presents = new Set(L.map((x) => x.metier)), cm = choixMetier(p.get("metier") || "", presents), S = cm.ids;
    const gardeM = (m) => !S.length || S.includes(String(m));
    const memeChoix = (a, b) => a.length === b.length && a.every((m) => b.includes(m));
    const versHash = (ids) => { const t = [...ids].sort((a, b) => a - b); return !t.length ? (cm.mes.length ? "tous" : "") : memeChoix(t, cm.mes) ? "" : t.join("-"); };
    const TR = [["marche", "Taille du marché"], ["remb", "Plan remboursé en moins de fabrications"], ["faveur", "Coût en Faveur"], ["nom", "Nom"]];
    const triLu = { gain: "marche", jours: "remb" }[p.get("tri")] || p.get("tri"), tri = TR.some(([k]) => k === triLu) ? triLu : "marche";
    const etat = ETATS_FAV.some(([k]) => k === p.get("etat")) ? p.get("etat") : "";
    const ensemble = p.get("vue") === "ensemble";
    const pp = cours ? cours.par_point : null, nMarchands = R.marchands || 0;
    const releve = doc.releve ? new Date(doc.releve).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";
    const tuile = (l, v, d) => `<div class="cle-t"><div class="l">${l}</div><div class="v">${v}</div><div class="d"><span>${d}</span></div></div>`;
    const certifs = tab(doc.colonnes_certification, doc.certifications);
    const duCamp = (L.length ? L[0].marchands : []).length;
    vue.innerHTML = `
      <div class="titre-page"><h1>Ce que la Faveur de marchand achète</h1>${aide("faveur")}<p class="sous">${fmtN(R.plans)} plans et ${fmtN(R.certifications)} certifications chez ${fmtN(nMarchands)} marchands${releve ? `, relevé de Wowhead Forever du ${esc(releve)}` : ""}</p></div>
      <p class="fv-intro">La Faveur de marchand est la monnaie des caisses détournées : remplir une caisse et la remettre rapporte de la Faveur. ${fmtN(nMarchands)} marchands la prennent, ${duCamp === 2 ? "un par métier dans chaque camp, " : ""}aux Tarides pour la Horde et aux Carmines pour l'Alliance, et vendent la même chose des deux côtés.</p>
      <div class="tuiles">
        ${tuile(`Cours du point de Faveur ${aide("faveur")}`, cours ? pieces(pp) : '<span class="nd">non chiffré</span>', cours ? `remise la moins chère au relevé du ${esc(cours.photo || "jour")} : <a href="#/objet/${esc(cours.caisse)}">${esc(cours.caisse_nom || "caisse " + cours.caisse)}</a>, ${esc(prixTexte(cours.remise))} pour ${fmtN(cours.points)} points` : "aucune caisse chiffrée au dernier relevé : pas d'équivalence en or")}
        ${tuile("Plans", fmtN(R.plans), `${fmtN(R.avec_produit)} donnent un objet à vendre, ${fmtN(R.enchantements)} sont des enchantements appliqués`)}
        ${tuile("Rentables aujourd'hui", fmtN(R.rentables), `sur ${fmtN((R.rentables || 0) + (R.perte || 0))} recettes chiffrées ; ${fmtN(R.jamais_vus)} produits jamais vus à cet hôtel des ventes`)}
        ${tuile("Certifications de métier", fmtN(R.certifications), certifs.length ? `<a href="#fv-certifs" data-ancre="fv-certifs">${fmtN(certifs[0].faveur)} Faveur chacune</a>${nb(certifs[0].or) ? `, soit environ ${esc(prixTexte(certifs[0].or))}` : ""}` : "")}
      </div>
      <div class="barre">
        <label class="champ"><span>Tri</span><select id="f-tri">${TR.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="f-q" value="${esc(p.get("q") || "")}" placeholder="plan ou produit"></label>
        <span class="compte" id="f-compte" role="status"></span>
      </div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="Métiers"><span class="puces-l">Métier</span>
          ${metiers.map(([k, v]) => `<button type="button" class="puce" data-fm="${esc(k)}" aria-pressed="${S.includes(k)}">${esc(v)} <span class="puce-n">${fmtN(L.filter((x) => x.metier === k).length)}</span></button>`).join("")}
          <button type="button" class="puce" id="f-tous" aria-pressed="${!S.length}">tous les métiers</button>
          ${cm.mes.length && !(S.length && memeChoix(S, cm.mes)) ? `<button type="button" class="puce" id="f-mes" title="Revenir à vos métiers mémorisés (réglage « Mes métiers »)">mes métiers</button>` : ""}</div>
      </div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="État des recettes" id="f-etats"></div>
        <div class="puces serre" role="group" aria-label="Regroupement"><span class="puces-l">Liste</span>
          <button type="button" class="puce" data-fvue="" aria-pressed="${!ensemble}">par métier</button><button type="button" class="puce" data-fvue="ensemble" aria-pressed="${ensemble}">classement d'ensemble</button></div>
        <div class="puces serre" role="group" aria-label="Marchands accessibles à"><span class="puces-l">Mon camp ${aide("camp")}</span>
          ${[["horde", "Horde"], ["alliance", "Alliance"], ["tous", "les deux"]].map(([k, v]) => `<button type="button" class="puce" data-camp="${k}" aria-pressed="${k === monCamp}">${v}</button>`).join("")}</div>
      </div>
      <div id="f-corps"></div>
      <section class="appr fv-certifs" id="fv-certifs" aria-label="Certifications de métier"><h2>Certifications de métier</h2><ul class="appr-l">${certifs.map((c) => `<li><span class="appr-t">${esc(c.metier != null ? metierFr(c.metier) : "")}</span><span>${lienExt(WH(c.objet), c.nom)}, <b>${fmtN(c.faveur)}</b>${NBSP}Faveur${nb(c.or) ? ` <span class="nd">(soit environ ${esc(prixTexte(c.or))})</span>` : ""}, chez ${marchandsTxt(c.marchands)}.</span></li>`).join("")}</ul>
        <p class="petit">Jamais vues à cet hôtel des ventes. Ni l'export SkillUp ni le relevé de Wowhead Forever ne disent à quoi elles servent. Aucune pour la Cuisine. ${AVJ}</p></section>
      <div class="g-tete fv-tete"><h2>Les autres monnaies</h2><span class="fv-n">ce que d'autres marchands vendent hors pièces</span></div>
      <div id="f-autres"></div>`;
    $("#f-tri").addEventListener("change", (e) => majHash({ tri: e.target.value === "marche" ? "" : e.target.value }));
    D.surTri = (t) => majHash({ tri: t === "marche" ? "" : t });
    vue.querySelectorAll("[data-fm]").forEach((b) => b.addEventListener("click", () => { const s = new Set(S); if (s.has(b.dataset.fm)) s.delete(b.dataset.fm); else s.add(b.dataset.fm); majHash({ metier: versHash(s) }); }));
    $("#f-tous").addEventListener("click", () => majHash({ metier: cm.mes.length ? "tous" : "" }));
    if ($("#f-mes")) $("#f-mes").addEventListener("click", () => majHash({ metier: "" }));
    vue.querySelectorAll("[data-fvue]").forEach((b) => b.addEventListener("click", () => majHash({ vue: b.dataset.fvue })));
    vue.querySelectorAll("[data-camp]").forEach((b) => b.addEventListener("click", () => { monCamp = b.dataset.camp; noterCamp(); router(); }));
    vue.querySelectorAll("[data-ancre]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); const el = document.getElementById(a.dataset.ancre); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }));
    /* Puces d'état : comptes de la sélection de métiers, avant le filtre de texte. */
    const duMetier = L.filter((x) => gardeM(x.metier));
    const gardeE = (x, e) => e === "" || (e === "chiffres" ? x.chiffre : x.etat === "rentable");
    $("#f-etats").innerHTML = ETATS_FAV.map(([k, v]) => `<button type="button" class="puce" data-fetat="${k}" aria-pressed="${k === etat}">${v} <span class="puce-n">${fmtN(duMetier.filter((x) => gardeE(x, k)).length)}</span></button>`).join("");
    $("#f-etats").querySelectorAll("[data-fetat]").forEach((b) => b.addEventListener("click", () => majHash({ etat: b.dataset.fetat })));
    /* Tri : à marché égal ou absent, les recettes chiffrées d'abord, puis les non chiffrables, les produits jamais vus, les enchantements. */
    const parNom = (a, b) => a.titre.localeCompare(b.titre, "fr");
    const parMarche = (a, b) => (a.rang - b.rang) || ((b.marche || 0) - (a.marche || 0)) || (a.faveur - b.faveur) || parNom(a, b);
    const cmp = { marche: parMarche, faveur: (a, b) => (a.faveur - b.faveur) || parMarche(a, b),
      remb: (a, b) => ((a.nfab ?? Infinity) - (b.nfab ?? Infinity)) || parMarche(a, b), nom: parNom }[tri];
    /* Le plan se rembourse en fabrications (son coût en or divisé par la marge d'une fabrication, arrondi au-dessus) et
       non plus en jours : le nombre de jours supposait ce qu'un vendeur écoule. */
    const remb = (n) => `plan remboursé en ${fmtN(n)}${NBSP}fabrication${n > 1 ? "s" : ""}`;
    const cols = entetes([{ t: "Plan" }, { t: "Coût du plan", num: true, tri: "faveur" }, { t: "Marge nette", num: true }, { t: "Demande" }, { t: "Taille du marché par jour", num: true, tri: "marche" }], tri);
    const ligne = (x) => {
      const pr = x.produit != null ? D.parId.get(x.produit) : null, lien = x.produit != null && x.spell != null ? `#/recette/${x.spell}` : null;
      const nomH = lien ? `<a class="nom ${qcl(pr && pr.qual)}" href="${lien}">${esc(x.titre)}</a>` : `<a class="nom" href="${WH(x.plan)}" target="_blank" rel="noopener">${esc(x.titre)}${NBSP}↗</a>`;
      const rv = x.rev, etqs = (rv && rv.plus ? `<span class="etq-v" title="Le plan lui-même se revend ici plus cher, commission déduite, que son coût en Faveur converti en or">revente${NBSP}&gt;${NBSP}coût</span>` : "")
        + (rv && x.lien !== "bop" ? '<span class="etq-f" title="Plan non lié : il s\'achète et se revend à un joueur">non lié</span>' : "") + etqRecharge(x.recharge_h ?? null) + etqLies(artF, compSp.get(x.spell));
      const sous = [x.produit_nom ? esc(x.nom) : null, esc(`${metierFr(x.metier)}${x.niveau ? " " + fmtN(x.niveau) : ""}`), x.rep ? `réputation : ${esc(repTexte(x.rep))}` : null, ensemble ? marchandsTxt(x.marchands) : null].filter(Boolean).join(" · ");
      const rev = rv ? `<span class="fv-rev">Le plan se revend ici${x.lien === "bop" ? " (Wowhead le dit lié, il est pourtant en vente)" : ""} : ${nb(rv.pl) && rv.st > 0 ? `<a href="#/objet/${x.plan}">${fmtN(rv.st)} en vente</a> à partir de ${esc(prixTexte(rv.pl))}` : `<a href="#/objet/${x.plan}">aucun en vente</a> au dernier relevé`}${nb(rv.mv7) ? `, médiane vendue 7${NBSP}j ${esc(prixTexte(rv.mv7))}, soit ${esc(prixTexte(rv.net))} net de commission` : ", aucune vente en 7 jours"}${nb(rv.vj) && rv.vj > 0 ? `, ${fmtQ(rv.vj)} vendu${rv.vj >= 2 ? "s" : ""} par jour` : ""}.</span>` : "";
      const tete = `<td class="c-objet"><div class="obj"><div><div class="nom-l">${nomH}${etqs}</div><span class="en">${sous}</span>${rev}</div></div></td>`;
      const cout = `<td class="c-a num"><b>${fmtN(x.faveur)}</b><span class="fv-u">${NBSP}Faveur</span>${nb(x.or) ? `<span class="fv-or" title="Au cours du point de Faveur du dernier relevé">≈${NBSP}${pieces(x.or)}</span>` : ""}</td>`;
      const demande = x.vendus_j > 0 ? `<div class="dem"><b>${fmtQ(x.vendus_j)}</b><span>${NBSP}par jour</span></div>` : `<span class="nd">${VIDE}</span>`;
      if (!x.chiffre) {
        const raison = x.etat === "enchantement" ? "enchantement appliqué : pas d'objet à vendre" : RAISONS_FAV[x.raison] || "non chiffrable";
        return `<tr${lien ? ` data-lien="${lien}"` : ""} class="nc">${tete}${cout}<td class="c-b"><span class="nc-r">${esc(raison)}</span></td><td class="c-c">${demande}</td><td class="c-tete num"><span class="nd">${VIDE}</span></td></tr>`;
      }
      const marcheH = `${nb(x.marche) ? `${montant(x.marche)}<span class="u">${NBSP}/j</span>` : `<span class="nd">${VIDE}</span>`}<span class="fv-rb">${x.marge > 0 ? (x.nfab != null ? remb(x.nfab) : "") : "à perte : plan jamais remboursé"}</span>`;
      /* Sur téléphone, le remboursement passe sur la ligne de la marge : le nom garde sa place à côté du marché. */
      const rbm = x.marge > 0 ? (x.nfab != null ? remb(x.nfab) : "") : "plan jamais remboursé";
      return `<tr data-lien="${lien}" class="${x.marge < 0 ? "negatif" : ""}">${tete}${cout}<td class="c-b num"><span class="fv-mg" data-m="marge">${pieces(x.marge)}</span><span class="sec">par fabrication</span>${rbm ? `<span class="fv-rbm">${rbm}</span>` : ""}</td><td class="c-c">${demande}</td><td class="c-tete num">${marcheH}</td></tr>`;
    };
    const section = (k, xs) => {
      const ms = k ? Object.keys(M).filter((id) => String(M[id].metier) === k) : [], nr = xs.filter((x) => x.etat === "rentable").length;
      const tete = k ? `<div class="g-tete fv-tete"><h2>${esc(metierFr(k))}</h2><span class="fv-n">${fmtN(xs.length)} plan${xs.length > 1 ? "s" : ""}${nr ? `, dont ${fmtN(nr)} rentable${nr > 1 ? "s" : ""}` : ""}</span><span class="fv-ms">${marchandsTxt(ms)}</span></div>` : "";
      return `${tete}<div class="liste-cadre"><table class="liste fav">${cols}<tbody>${xs.map(ligne).join("")}</tbody></table></div>`;
    };
    let filtre = p.get("q") || "";
    const rendre = () => {
      const fq = norm(filtre.trim());
      const sel = duMetier.filter((x) => gardeE(x, etat) && (!fq || x.k.includes(fq))).sort(cmp);
      const groupes = ensemble ? (sel.length ? [[null, sel]] : []) : metiers.map(([k]) => [k, sel.filter((x) => x.metier === k)]).filter(([, xs]) => xs.length);
      $("#f-corps").innerHTML = groupes.map(([k, xs]) => section(k, xs)).join("") || '<p class="rien">Aucun plan ne correspond.</p>';
      $("#f-compte").textContent = (S.length ? (S.length > 3 ? `${fmtN(S.length)} métiers` : S.map(metierFr).sort((a, b) => a.localeCompare(b, "fr")).join(", ")) + " : " : "") + `${fmtN(sel.length)} plan${sel.length > 1 ? "s" : ""}`;
    };
    rendre();
    $("#f-q").addEventListener("input", (e) => { filtre = e.target.value; noterParam("q", filtre.trim()); rendre(); });
    /* Les autres monnaies : une carte repliée par monnaie ou objet exigé. Un objet exigé en vente ici donne un prix en or. */
    const colA = doc.colonnes_autre, nomsA = new Map();
    for (const s of doc.autres || []) for (const m of s.marchands) for (const l of tab(colA, m.lignes)) nomsA.set(l.objet, l.nom);
    $("#f-autres").innerHTML = (doc.autres || []).map((s) => {
      const monnaie = s.type === "monnaie", oc = monnaie ? null : D.parId.get(s.id), prixU = oc && oc.st > 0 && nb(oc.pl) ? oc.pl : null;
      const nomS = MONNAIES_FR[s.nom] || (oc ? oc.nom : s.nom), n = s.marchands.reduce((a, m) => a + m.lignes.length, 0);
      const lienS = monnaie ? lienExt(WHC(s.id), "la monnaie sur Wowhead") : oc ? `<a href="#/objet/${oc.id}">sa fiche à cet hôtel des ventes</a>` : lienExt(WH(s.id), "l'objet sur Wowhead");
      const ou = prixU ? `En vente ici à partir de <b>${esc(prixTexte(prixU))}</b> l'unité (plancher du jour), ${fmtN(oc.st)} en vente en médiane sur la journée : le prix en or de chaque ligne est donné à ce plancher.` : oc ? "Déjà vu à cet hôtel des ventes, aucun en vente au dernier relevé." : monnaie ? "Pas de cours connu ici." : "Jamais vu à cet hôtel des ventes.";
      const ligneA = (l) => { const o = D.parId.get(l.objet);
        const nomL = l.spell != null ? `<a href="#/recette/${l.spell}">${esc(l.nom)}</a>` : o ? `<a href="#/objet/${o.id}">${esc(o.nom)}</a>` : lienExt(WH(l.objet), l.nom);
        const ech = l.note && String(l.note).startsWith("echange:") ? String(l.note).split(":") : null;
        const note = l.note === "fiche" ? ' <span class="nd">(d\'après la fiche du plan : absent de la liste du marchand)</span>' : ech ? ` <span class="nd">(ou en échange de ${fmtN(Number(ech[2]))}${NBSP}× ${esc(nomsA.get(Number(ech[1])) || "objet " + ech[1])})</span>` : "";
        return `<li><b>${fmtN(l.quantite)}</b><span>${nomL}${prixU ? ` <span class="nd">soit ${esc(prixTexte(l.quantite * prixU))}</span>` : ""}${note}</span></li>`; };
      return `<details class="carte fv-autre"><summary><b>${esc(nomS)}</b><span class="fv-n">${fmtN(n)} objet${n > 1 ? "s" : ""} chez ${esc(s.marchands.map((m) => (M[m.id] || {}).nom || "marchand " + m.id).join(", "))}</span></summary>
        <p class="petit">Voir ${lienS}. ${ou}</p>
        ${s.marchands.map((m) => `<h4>${marchandTxt(m.id)}</h4><ul class="fv-l">${tab(colA, m.lignes).map(ligneA).join("")}</ul>`).join("")}</details>`;
    }).join("") || '<p class="rien">Aucune autre monnaie relevée.</p>';
  }

  // --------------------------------------------------------------------- recherche
  function chercher(q, n = 50) {
    const fq = norm(q.trim());
    if (fq.length < 2) return [];
    const mots = fq.split(/\s+/).filter(Boolean);
    return D.index.filter((o) => mots.every((m) => o.k.includes(m))).sort((a, b) => (b.vj - a.vj) || (b.vtot - a.vtot)).slice(0, n);
  }
  function tableIndex(objets, vide) {
    return `<div class="liste-cadre"><table class="liste">${entetes(COLS_OBJETS().map((c) => ({ ...c, tri: null })))}<tbody>${objets.map((o) => ligneObjet(deIndex(o))).join("") || ligneRien(vide)}</tbody></table></div>`;
  }
  function vueRecherche(q) {
    titre("Recherche");
    const hits = chercher(q || "", 300);
    $("#vue").innerHTML = `<div class="titre-page"><h1>Recherche <small>« ${esc(q || "")} »</small></h1><p class="sous">${hits.length ? `${fmtN(hits.length)} objet${hits.length > 1 ? "s" : ""}${hits.length === 300 ? " ou plus" : ""}, chiffres des 7 derniers jours` : ""}</p></div>
      ${tableIndex(hits, (q || "").trim().length < 2 ? "Deux lettres au moins." : "Aucun objet vu à l'hôtel des ventes ne porte ce nom.")}`;
    majEpingles();
  }
  /* Champ vide, le panneau montre la mémoire (05/12/2026) : les dix dernières recherches, puis les favoris. Dès deux
     lettres, il montre les objets trouvés, comme avant. Une ligne du panneau est { o, memo } pour un objet (memo : il
     entre dans la mémoire quand on l'ouvre), { q } pour une recherche gardée, { lien, texte } pour un renvoi. */
  function brancherRecherche() {
    const inp = $("#q"), sug = $("#suggestions");
    let focus = -1, hits = [];
    const fermer = () => { sug.hidden = true; sug.innerHTML = ""; focus = -1; };
    const aller = (id, memo) => { if (memo) noterRecherche(Number(id)); location.hash = `#/objet/${id}`; inp.value = ""; fermer(); inp.blur(); };
    const lancer = (q) => { noterRecherche(q.slice(0, 60)); location.hash = `#/recherche?q=${encodeURIComponent(q)}`; fermer(); inp.blur(); };
    const choisir = (h) => {
      if (!h) return;
      if (h.q != null) { inp.value = h.q; lancer(h.q); }
      else if (h.lien) { location.hash = h.lien; inp.value = ""; fermer(); inp.blur(); }
      else aller(h.o.id, h.memo);
    };
    const ligne = (h, i) => {
      const cl = i === focus ? " focus" : "";
      if (h.q != null) { const n = chercher(h.q, 300).length; return `<button type="button" data-i="${i}" class="sug-q${cl}"><span><span class="nom">${LOUPE}${esc(h.q)}</span></span><span class="petit"><span class="en">${n >= 300 ? "300 objets ou plus" : `${fmtN(n)} objet${n > 1 ? "s" : ""}`}</span></span></button>`; }
      if (h.lien) return `<button type="button" data-i="${i}" class="sug-tout${cl}">${esc(h.texte)}</button>`;
      const o = h.o;
      return `<button type="button" data-i="${i}"${cl ? ' class="focus"' : ""}><span><span class="nom ${qcl(o.qual)}">${esc(o.nom)}</span><span class="en">${esc([o.en, campCourt(o.id)].filter(Boolean).join(" · "))}</span></span><span class="petit">${pieces(o.mv7 ?? o.pl)}<span class="en">${fmtQ(o.vj)} par jour</span></span></button>`;
    };
    /* le panneau s'arrête au bas de la partie visible de l'écran (clavier du téléphone compris) ou à la barre du bas */
    const caler = () => {
      if (sug.hidden) return;
      const vv = window.visualViewport, nav = $(".nav");
      let bas = vv ? vv.offsetTop + vv.height : window.innerHeight;
      if (nav && getComputedStyle(nav).position === "fixed") bas = Math.min(bas, nav.getBoundingClientRect().top);
      sug.style.maxHeight = Math.max(160, Math.round(bas - sug.getBoundingClientRect().top - 8)) + "px";
    };
    const ouvrir = () => {
      let html;
      if (norm(inp.value.trim()).length >= 2) {
        hits = chercher(inp.value, 8).map((o) => ({ o, memo: true }));
        html = hits.length ? hits.map(ligne).join("") : '<div class="rien">Aucun objet vu à l\'hôtel des ventes ne porte ce nom.</div>';
      } else if (inp.value.trim()) { fermer(); return; }
      else {
        const rec = recherches.map((x) => typeof x === "string" ? { q: x } : { o: D.parId.get(x), memo: true }).filter((h) => h.q != null || h.o);
        const favs = epingles.map((i) => D.parId.get(i)).filter(Boolean);
        const fav = favs.slice(0, FAV_SUG).map((o) => ({ o }));
        if (favs.length > FAV_SUG) fav.push({ lien: "#/mes-objets", texte: `Tous les favoris (${fmtN(favs.length)})` });
        hits = [...rec, ...fav];
        if (!hits.length) { fermer(); return; }
        html = (rec.length ? `<div class="sug-t"><span>Recherches récentes</span><button type="button" data-eff>Effacer</button></div>${rec.map((h, i) => ligne(h, i)).join("")}` : "")
          + (fav.length ? `<div class="sug-t"><span>Favoris</span></div>${fav.map((h, i) => ligne(h, rec.length + i)).join("")}` : "");
      }
      sug.innerHTML = html;
      sug.hidden = false;
      caler();
      const f = $(".focus", sug);
      if (f) f.scrollIntoView({ block: "nearest" });
    };
    /* mousedown et non click : le champ garde le focus, la liste peut défiler sans se fermer */
    sug.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-eff")) { recherches = []; boite.ecrire("hv-recherches", recherches); focus = -1; ouvrir(); return; }
      choisir(hits[Number(b.dataset.i)]);
    });
    if (window.visualViewport) window.visualViewport.addEventListener("resize", caler);
    inp.addEventListener("input", () => { focus = -1; ouvrir(); });
    inp.addEventListener("focus", ouvrir);
    inp.addEventListener("blur", () => setTimeout(fermer, 120));
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); focus = Math.min(hits.length - 1, focus + 1); ouvrir(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); focus = Math.max(-1, focus - 1); ouvrir(); }
      else if (e.key === "Escape") fermer();
    });
    $("#recherche").addEventListener("submit", (e) => {
      e.preventDefault();
      if (focus >= 0 && hits[focus]) { choisir(hits[focus]); return; }
      const q = inp.value.trim();
      if (q.length >= 2) lancer(q);
    });
  }

  // ------------------------------------------------------------ favoris, mes métiers
  function vueMesObjets() {
    titre("Favoris");
    const rendre = () => {
      const xs = epingles.map((i) => D.parId.get(i)).filter(Boolean);
      $("#vue").innerHTML = `<div class="titre-page"><h1>Favoris</h1>${aide("mes")}<p class="sous">${xs.length ? `${fmtN(xs.length)} favori${xs.length > 1 ? "s" : ""}, chiffres des 7 derniers jours` : ""}</p></div>
        ${tableIndex(xs, "Aucun favori. Touchez l'étoile d'un objet, dans une liste ou sur sa fiche, pour le retrouver ici et sous le champ de recherche.")}
        <p class="mn-marche">Métiers, niveaux, camp et remise chez les marchands : <a href="#/profil">Mon profil</a>${mesMetiers.length ? ` (${esc(mesMetiers.map(metierFr).join(", "))})` : ""}</p>`;
      majEpingles();
    };
    rendre();
    D.rafraichir = rendre;
  }

  // ------------------------------------------------------------------------ méthode
  async function vueMethode(vivant) {
    titre("Méthode");
    const [art, farm] = await Promise.all([chargerFacultatif("data/artisanat.json"), chargerFacultatif("data/farm.json")]);
    if (!vivant()) return;
    const m = D.meta, sx = (farm && farm.seuils) || {};
    const extra = {
      bis: D.bis ? `Aujourd'hui : ${D.bis.source.nom} ${D.bis.source.version}, listes mises à jour du ${dateFr(D.bis.source.maj_min)} au ${dateFr(D.bis.source.maj_max)} par leurs auteurs, relevées le ${dateFr(D.bis.source.extrait)} ; ${fmtN(Object.keys(D.bis.objets).length)} objets de cet hôtel ou de ses recettes y sont classés, dont ${fmtN((D.bis.resume || {}).rang1)} au premier rang d'au moins une spécialisation.` : "",
      etoiles: etoilesMethode(art),
      artisanat: art ? `Aujourd'hui : commission de ${fmtN(100 * art.commission)} %, prix des composants du ${dateFr(art.jour)}.` : "",
      farm: farm ? `Seuils du jour : au moins ${prixTexte(sx.valeur_min ?? 300)} l'unité, ${fmtN(sx.ventes_jour_min ?? 2)} ventes par jour et ${fmtN(100 * (sx.taux_min ?? 0.2))} % de ce qui est posté qui part.` : "",
    };
    const sec = (cle) => { const [t, x] = AIDES[cle]; return `<section id="m-${cle}"><h2>${esc(t)}</h2><p>${esc(cle === "farm" ? FARM_BASE : x)}</p>${extra[cle] ? `<p>${esc(extra[cle])}</p>` : ""}</section>`; };
    const groupe = (t, cles) => `<h3>${t}</h3>${cles.map(sec).join("")}`;
    /* Lexique (lot 5, 05/12/2026) : les mots du site en regard de ceux de la chaîne de collecte, de l'addon et des
       signaux. Le premier niveau du site parle comme le joueur ; le détail et les notes gardent les termes de la chaîne. */
    const LEX = [
      ["Prix vendu", "médiane vendue", "La moitié des unités vendues sont parties à ce prix ou moins. Sur une fiche, c'est celui des 7 derniers jours."],
      ["Le moins cher en vente", "plancher", "L'annonce la moins chère, en médiane sur les relevés du jour."],
      ["Part vendue", "écoulement", "Unités vendues pour 100 déposées : « 60 % de ce qui est posté se vend ». Au-dessus de 100 %, il s'en vend plus qu'il ne s'en poste et le stock se vide."],
      ["Heures de stock", "couverture", "Ce qui reste en vente en fin de journée, rapporté au rythme des ventes."],
      ["Prix auquel poster", "prix conseillé", "Le prix calculé par la chaîne de collecte d'après les annonces en vente et les ventes des 7 jours, avec sa durée d'annonce et son délai de vente."],
      ["Ce qui va monter, ça se tend", "tension", "Quatre conditions lues sur la dernière journée complète : peu de stock, une part vendue qui tient, un stock qui fond, le moins cher en vente au-dessus du prix vendu."],
      ["Vaut le coup", "", `Une recette rentable au prix vendu des 7 jours, qui laisse au moins ${fmtN(100 * COUP.marge)}${NBSP}% de son coût et dont le marché pèse au moins ${prixCourt(COUP.marche)} par jour.`],
      ["Taille du marché", "", "Ce que laisse une fabrication, fois toutes les ventes du produit par jour : l'or que ce produit rapporte à l'ensemble de ses vendeurs, à partager entre eux. Le site ne dit pas ce qu'un vendeur en tire."],
      ["Marge fragile", "", "Rentable au prix vendu des 7 jours, à perte au moins cher en vente du moment."],
      ["Hors (un objet lié quand ramassé)", "", "Sur une recette : le coût et la marge sont calculés sans cet objet, que le jeu lie à qui le ramasse. Il ne s'achète pas à l'hôtel des ventes : il faut l'obtenir soi-même, et la marge affichée est ce que la fabrication laisse à qui l'a déjà."],
      ["Opération étrange", "anomalie", "Une annonce partie à un prix sans rapport avec le marché, le plus souvent retirée par son vendeur. Le garde-fou ou la règle des retraits l'écarte du compte des ventes ; quand elle reste comptée, la page Anomalies la donne à regarder."],
      ["Journée complète", "", "Une journée close dont la collecte est entière. La journée en cours et les journées de collecte incomplète sont écartées des comparaisons."],
      ["À vérifier en jeu", "", "Une donnée relevée hors du jeu, sur Wowhead ou dans un addon, que personne n'a encore confirmée en jeu."],
    ];
    const lexique = `<h3>Lexique</h3><section id="m-lexique"><p>Les mots du site, suivis en petit de ceux de la chaîne de collecte, de l'addon et des signaux quand ils diffèrent.</p>
      <dl class="lexique">${LEX.map(([mot, chaine, def]) => `<div><dt>${esc(mot)}${chaine ? `<small>${esc(chaine)}</small>` : ""}</dt><dd>${esc(def)}</dd></div>`).join("")}</dl></section>`;
    $("#vue").innerHTML = `<div class="titre-page"><h1>Méthode et sources</h1></div><div class="methode">
      ${lexique}
      ${groupe("Les mesures", ["ventes", "anomalies", "mediane", "plancher", "ecoulement", "stock", "courbe", "tendance", "soutenu"])}
      ${groupe("L'accueil", ["aVendre", "aFabriquer"])}
      ${groupe("Le marché", ["or", "h24", "annonces", "suivis", "monte", "manque"])}
      ${groupe("La fiche d'un objet", ["verdict", "conseil", "pv", "tension", "tension_bilan", "fourchette", "profondeur", "heures", "paliers", "recettes"])}
      ${D.bis ? groupe("L'équipement", ["bis"]) : ""}
      ${groupe("Artisanat et farm", ["artisanat", "marge", ...(D.etoiles ? ["etoiles"] : []), "apprendre", "camp", "faveur", "commissions", "caisses", "farm"])}
      ${groupe("Vos réglages", ["mes", "metiers", "remise"])}
      ${groupe("Sources et fraîcheur", ["fraicheur"])}
      <section><h2>Sources</h2><p>Hôtel des ventes ${esc(m.hotel)} (Horde, règle Normale) de WoW Forever, d'après les photos horaires de l'API Battle.net depuis le ${esc(dateFr(m.premier_jour))} : ${fmtN(m.n_objets)} objets vus, ${fmtN(m.journees.length)} journées. Noms anglais pour ${fmtN(m.n_noms_en)} objets. Recettes et sources : SkillUp Forever${m.skillup && m.skillup.build ? ` (${esc(m.skillup.build)})` : ""}.${D.bis ? ` Rang par spécialisation : listes de niveau 60 de l'addon <a href="${esc(D.bis.source.url)}" target="_blank" rel="noopener">${esc(D.bis.source.nom)}</a> ${esc(D.bis.source.version)}, relevées le ${esc(dateFr(D.bis.source.extrait))}, reprises telles quelles.` : ""}</p>
        <p>Données régénérées le ${esc(new Date(m.genere_utc).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }))}. Les blocs dont la donnée n'est pas encore produite par la chaîne ne sont pas affichés.</p></section></div>`;
  }

  // ------------------------------------------------- bulles d'aide et infobulle
  const boiteAide = $("#aide"), info = $("#info");
  let aideDe = null;
  function fermerAide() { if (aideDe) aideDe.setAttribute("aria-expanded", "false"); aideDe = null; boiteAide.hidden = true; }
  function ouvrirAide(b) {
    if (aideDe === b) { fermerAide(); return; }
    fermerAide();
    const a = AIDES[b.dataset.aide]; if (!a) return;
    aideDe = b; b.setAttribute("aria-expanded", "true");
    boiteAide.textContent = "";
    const t = document.createElement("b"); t.textContent = a[0];
    const l = document.createElement("a"); l.href = "#/methode"; l.textContent = "Toute la méthode";
    boiteAide.append(t, document.createTextNode(a[1]), document.createElement("br"), l);
    boiteAide.hidden = false;
    const r = b.getBoundingClientRect(), larg = boiteAide.offsetWidth, vw = document.documentElement.clientWidth;
    boiteAide.style.left = Math.max(12, Math.min(vw - larg - 12, r.left - 14)) + window.scrollX + "px";
    boiteAide.style.top = r.bottom + 8 + window.scrollY + "px";
  }
  function montrerInfo(el) {
    let d; try { d = JSON.parse(el.dataset.bulle); } catch (e) { return; }
    info.innerHTML = `<div class="t">À ${pieces(d.p)}</div>` + rangee(null, "En vente à ce prix", fmtN(d.q)) + rangee(null, "À ce prix ou moins", fmtN(d.cumul));
    info.hidden = false;
    const r = el.getBoundingClientRect(), l = info.offsetWidth, hh = info.offsetHeight, vw = document.documentElement.clientWidth;
    info.style.left = Math.max(8, Math.min(vw - l - 8, r.right - l)) + "px";
    info.style.top = (r.top - hh - 6 < 8 ? r.bottom + 6 : r.top - hh - 6) + "px";
  }
  document.addEventListener("pointerover", (e) => { const el = e.target.closest && e.target.closest("[data-bulle]"); if (el) montrerInfo(el); else info.hidden = true; });
  document.addEventListener("focusin", (e) => { const el = e.target.closest && e.target.closest("[data-bulle]"); if (el) montrerInfo(el); else info.hidden = true; });
  window.addEventListener("scroll", () => { info.hidden = true; }, { passive: true });

  // ------------------------------------------------------------ clics délégués
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t.closest) return;
    const a = t.closest(".aide");
    if (a) { e.preventDefault(); e.stopPropagation(); ouvrirAide(a); return; }
    if (!t.closest("#aide")) fermerAide();
    const ep = t.closest(".epingle");
    if (ep) { e.preventDefault(); basculerEpingle(Number(ep.dataset.id)); return; }
    const pm = t.closest(".puce[data-metier]");
    if (pm) { const k = pm.dataset.metier; mesMetiers = mesMetiers.includes(k) ? mesMetiers.filter((x) => x !== k) : [...mesMetiers, k]; boite.ecrire("hv-metiers", mesMetiers); pm.setAttribute("aria-pressed", mesMetiers.includes(k)); return; }
    const rm = t.closest(".puce[data-remise]");
    if (rm) { const k = Number(rm.dataset.remise); if (REMISES.includes(k) && k !== maRemise) { maRemise = k; boite.ecrire("hv-remise", [k]); router(); } return; }
    const vl = t.closest(".puce[data-ville]");
    if (vl) { const k = vl.dataset.ville; if (VILLES.some(([v]) => v === k) && k !== maVille) { maVille = k; boite.ecrire("hv-ville", [k]); router(); } return; }
    const tr = t.closest("th .tri");
    if (tr && D.surTri) { D.surTri(tr.dataset.tri); return; }
    const l = t.closest("[data-lien]");
    if (l && !t.closest("a, button, select, input, label")) location.hash = l.dataset.lien;
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { fermerAide(); info.hidden = true; } });

  // ----------------------------------------------------------------- fraîcheur
  /* Pastille de l'en-tête : date et âge de la dernière photo ; orange au-delà de 2 heures. */
  function majFraicheur() {
    const el = $("#fraicheur"), m = D.meta;
    if (!m || !m.photo_utc) { el.textContent = ""; return; }
    const min = Math.max(0, (Date.now() - Date.parse(m.photo_utc)) / 60000), retard = min > 120;
    const age = min < 1 ? "à l'instant" : min < 60 ? `il y a ${Math.round(min)} min` : min < 2880 ? `il y a ${Math.floor(min / 60)} h${Math.round(min % 60) ? " " + p2(Math.floor(min % 60)) : ""}` : `il y a ${Math.round(min / 1440)} j`;
    const pp = String(m.photo_paris || ""), date = pp.length >= 16 ? pp.slice(0, 5) + " " + pp.slice(11, 16) : pp;
    el.className = "photo" + (retard ? " retard" : "");
    el.title = retard ? "La dernière photo de l'hôtel des ventes a plus de 2 heures : la collecte est en retard." : "Dernière photo de l'hôtel des ventes intégrée par la collecte";
    el.innerHTML = `<i></i><span><span class="pp">photo du </span><span class="pd${retard ? " court" : ""}">${esc(date)}, </span><span class="age">${age}</span>${retard ? '<span class="rt">, <span class="si-large">collecte </span>en retard</span>' : ""}</span>`;
    if (retard && !D.verif) {
      /* avant de crier au retard sur un onglet resté ouvert : la chaîne a peut-être publié une photo plus récente */
      D.verif = setTimeout(() => { D.verif = null; }, 600000);
      fetch("data/meta.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((n) => {
        if (n && n.photo_utc && Date.parse(n.photo_utc) > Date.parse(m.photo_utc)) {
          el.className = "photo"; el.innerHTML = '<i></i><button type="button" id="recharger">Nouvelle photo, actualiser</button>';
          $("#recharger").addEventListener("click", () => location.reload());
          clearInterval(D.horloge);
        }
      }).catch(() => { /* hors ligne : la pastille reste à l'orange */ });
    }
  }

  // --------------------------------------------------- commissions, caisses détournées
  /* Pages « Commissions » et « Caisses détournées ». Une seule page, « Caisses et commissions », les a réunies le
     06/12/2026 au matin ; remarque d'Emmanuel le même jour : ce sont deux mécaniques différentes, et les commissions, le
     point de départ, ne s'y voyaient pas (chaque ligne portait le nom de l'objet à livrer, pas celui de la commission).
     Demande d'origine : « identifier les caisses ou les commissions (scellées ou non) les plus optimales en terme de
     rapport coût/progression ». data/logistique.json vient de site_logistique.py et sert les deux pages : une ligne par
     commission d'artisan (la commission au moins cher en vente, l'objet demandé acheté ou fabriqué), les trois
     commissions scellées, les caisses détournées de l'analyse du relevé et le reçu de livraison. Les pages ne recalculent
     que ce que leurs réglages changent : la façon d'obtenir l'objet demandé et les pièces rendues. Fichier facultatif :
     sans lui (site.logistique.actif à false), les pages le disent et la navigation tait leurs liens (clé logistique de
     meta.json). L'ancienne adresse #/logistique mène à #/commissions. */
  const LG_TRIS = [["point", "Le point de réputation"], ["total", "Coût total"], ["commission", "Prix de la commission"], ["objet", "Coût de l'objet demandé"], ["trajet", "Trajet"], ["nom", "Nom"]];
  /* Regroupements de la page des commissions (réglage « Voir ») et leurs tris. LG_TJ : les tris qui demandent les temps
     de trajet, retirés quand le fichier n'en porte pas. */
  const LG_VUES = [["", "par commission"], ["pnj", "par PNJ"], ["zone", "par zone"]];
  const LG_TRIS_G = [["point", "Le point de réputation"], ["rep", "Réputation"], ["minute", "Réputation par minute"], ["trajet", "Trajet"], ["total", "Coût total"], ["nom", "Nom"]];
  const LG_TJ = ["trajet", "minute"];
  const LG_NC = '<span class="nd">non chiffré</span>';
  const lgTuile = (l, v, d, bulle) => `<div class="cle-t"${bulle ? ` title="${esc(bulle)}"` : ""}><div class="l">${l}</div><div class="v">${v}</div><div class="d"><span>${d}</span></div></div>`;
  const lgPuce = (attr, val, actif, lib) => `<button type="button" class="puce" ${attr}="${val}" aria-pressed="${actif}">${lib}</button>`;
  const lgNom = (i) => { const o = D.parId.get(i); return o ? o.nom : "objet " + i; };
  const lgPoint = (v) => `${pieces(v)}<span class="u">${NBSP}le point</span>`;
  /* Temps de trajet (06/12/2026, demande d'Emmanuel : « intégrer la notion de "voyage" », au départ de l'hôtel des ventes
     d'Orgrimmar, d'Undercity ou de Thunder Bluff, aller simple). Le bloc trajets de data/logistique.json donne, par
     commission, le point d'accès (maître de vol, zeppelin ou monture), les minutes à monture ensuite et le temps total
     depuis chaque ville. Rend null sans ce bloc, ou si la ville du lecteur n'y est pas : la page ne montre alors aucun
     trajet. Sinon { ville, sans, de } : de(id) rend { min, acces, moyen, sol, mesA, mesS, sur }, ou rien si le trajet de cette
     commission n'est pas relevé. */
  const trajetsLus = (doc) => {
    const T = doc && doc.trajets, i = T && Array.isArray(T.villes) ? T.villes.findIndex((v) => v[0] === maVille) : -1;
    if (i < 0 || !Array.isArray(T.lignes)) return null;
    const M = new Map(tab(T.colonnes, T.lignes).filter((t) => Array.isArray(t.minutes) && nb(t.minutes[i]))
      .map((t) => {
        const sol = nb(t.sol) ? Number(t.sol) : 0, mesA = (Array.isArray(t.mesure) && t.mesure[i]) || "", mesS = t.mesure_sol || "";
        return [t.id, { min: Number(t.minutes[i]), acces: t.acces || "", moyen: t.moyen, sol, mesA, mesS, sur: !!mesA && (!sol || !!mesS) }];
      }));
    return { ville: T.villes[i][1], sans: Array.isArray(T.sans) ? T.sans : [], de: (id) => M.get(id) };
  };
  /* Une durée : « ≈ 7,5 min » tant qu'elle est estimée, « 7,5 min » une fois mesurée en jeu. Un trajet est mesuré (sur)
     quand son accès l'est depuis la ville du lecteur (mesA, une date) et ses minutes à monture aussi (mesS), s'il en a. */
  const lgMin = (v, mesure) => `${mesure ? "" : "≈" + NBSP}${fmtN(v, 1)}${NBSP}min`;
  /* Ce que les deux pages tirent du fichier, selon deux réglages : mode (comment obtenir l'objet demandé : « moins », le
     moins cher des deux ; « achat », tout à l'hôtel ; « mes », fabriqué avec vos métiers) et net (pièces rendues déduites). */
  function logistiqueLue(doc, mode, net) {
    const PAL = doc.paliers || {}, B = doc.bourses || {}, BD = doc.bourses_detail || {}, recu = doc.recu || {};
    const bourseDe = (rep) => net ? (B[rep] || 0) : 0;
    /* L'objet demandé selon le réglage : [coût, voie]. « mes » : fabriqué quand le métier est l'un des vôtres, au niveau
       voulu quand il est renseigné, sinon acheté. */
    const peutFab = (x) => nb(x.fab) && x.metier != null && mesMetiers.includes(String(x.metier)) && (niveauDe(x.metier) == null || !nb(x.niveau) || niveauDe(x.metier) >= x.niveau);
    const achatDe = (x) => [x.achat, nb(x.achat) ? "achat" : null];
    const objetVoulu = (x) => mode === "achat" ? achatDe(x) : mode === "mes" ? (peutFab(x) ? [x.fab, "fab"] : achatDe(x)) : [x.cout, x.voie];
    /* Une commission : oc est sa propre fiche (son nom, « Commission d'artisan : ... », et son nom anglais), o celle de
       l'objet qu'elle demande. */
    const L = tab(doc.colonnes, doc.commissions).map((x) => {
      const o = D.parId.get(x.produit), oc = D.parId.get(x.id), [coutR, voieR] = objetVoulu(x), nom = (o && o.nom) || x.produit_en || "objet " + x.produit;
      const nomC = (oc && oc.nom) || "Commission d'artisan : " + nom;
      const totalR = nb(x.prix) && nb(coutR) ? x.prix + coutR - bourseDe(x.reputation) : null, zoneFr = x.zone ? ZONES_FR[x.zone] || x.zone : "";
      return { ...x, o, oc, nom, nomC, coutR, voieR, totalR, pp: totalR == null ? null : totalR / x.reputation, zoneFr, m: x.metier == null ? "" : String(x.metier),
        k: [nomC, oc && oc.en, nom, x.produit_en, x.lieu, x.zone, zoneFr].map(norm).join(" | ") };
    });
    /* Commissions scellées : le coût attendu se recalcule sur les commissions du palier, telles que le réglage les chiffre. */
    const E = (doc.scellees || []).map((s) => {
      const issues = L.filter((x) => x.reputation === s.reputation), couts = issues.map((x) => x.coutR).filter(nb).sort((a, b) => a - b);
      const moy = couts.length ? Math.floor(couts.reduce((a, b) => a + b, 0) / couts.length) : null;
      const attendu = nb(s.prix) && moy != null ? s.prix + moy - bourseDe(s.reputation) : null;
      return { ...s, n: issues.length, nc: couts.length, moy, mini: couts.length ? couts[0] : null, maxi: couts.length ? couts[couts.length - 1] : null,
        attendu, pp: attendu == null ? null : attendu / s.reputation };
    });
    /* Caisses détournées : la remise et le point de Faveur, les moins chères d'abord, les non chiffrées à la fin. */
    const K = tab(doc.colonnes_caisses, doc.caisses).map((c) => {
      const o = D.parId.get(c.id), remiseR = nb(c.remise) ? c.remise - (net ? (c.pieces || 0) : 0) : null;
      return { ...c, o, nom: o ? o.nom.replace(/^[^:]*:\s*/, "") : "caisse " + c.id, lotR: c.lot != null && c.lots ? c.lots[c.lot] : null, remiseR,
        pf: remiseR != null && c.faveur ? remiseR / c.faveur : null };
    }).sort((a, b) => ((a.pf == null) - (b.pf == null)) || ((a.pf || 0) - (b.pf || 0)) || (a.id - b.id));
    const mK = K.find((c) => c.pf != null) || null;
    /* Le reçu de livraison : le chiffre de l'export tant que rien n'est déduit, recalculé avec les pièces rendues sinon. */
    const recuCout = !mK || !nb(recu.cout) ? null : net ? Math.round(recu.faveur * mK.pf) + recu.prix_caisse - (recu.pieces || 0) : recu.cout;
    const recuPp = recuCout == null || !recu.reputation ? null : recuCout / recu.reputation;
    return { PAL, B, BD, recu, L, E, K, mK, recuCout, recuPp };
  }

  /* « Commissions » : la réputation. Chaque ligne porte le nom de la commission, l'objet en vente à l'hôtel des ventes ;
     l'objet qu'elle demande vient ensuite. En tête, une tuile par commission scellée et une pour la voie des caisses :
     elles ne dépendent que des deux réglages, pas des filtres. Le compte, lui, suit la sélection. Les filtres rares sont
     repliés, comme sur la page des recettes, pour que la liste commence haut.
     Regroupements (06/12/2026, demande d'Emmanuel : « identifier les PNJ les plus rentables en terme de points/argent ») :
     un PNJ qui reçoit plusieurs commissions, ou une zone, vaut par la somme. Le réglage « Voir » (?vue=pnj, ?vue=zone)
     donne une ligne par groupe : sa réputation, ses commissions, son coût total et son point de réputation.
     Correctif Blizzard du 08/12/2026 (09/12/2026, remarque d'Emmanuel : « Les commissions d'artisan ont changé elles
     rapportent plus de réputation ») : une commission ne se rend plus qu'une fois (elle se rendait chaque jour) et rend
     175, 225 ou 300 points (75, 125 et 200 jusque-là). Les valeurs viennent du fichier (paliers, bourses_detail,
     correctif) ; la page ne dit plus « par jour », et une ancienne adresse (?palier=200) mène au palier d'aujourd'hui.
     Le même jour, sa seconde demande : la liste « À rendre », jugée « un peu trop "brut" », reçoit des séparateurs et,
     pour chaque objet, « l'alternative "achat à l'hv" ou fabrication en affichant la différence de prix » (voiesDe).
     Le trajet n'entre pas
     dans le coût d'un groupe : il s'estime à part (trajetsLus), depuis la ville de départ du lecteur. Un regroupement porte la
     colonne « Depuis (ville) » : la durée, aller simple, et la réputation par minute ; la liste par commission donne la
     durée à la suite du lieu de remise. */
  async function vueCommissions(p, vivant) {
    const vue = $("#vue");
    titre("Commissions");
    vue.innerHTML = '<div class="titre-page"><h1>Commissions</h1></div><p class="attente">Chargement…</p>';
    const doc = await chargerFacultatif("data/logistique.json");
    if (!vivant()) return;
    if (!doc) { vue.innerHTML = `<div class="titre-page"><h1>Commissions</h1></div><p class="rien">Cette page n'est pas publiée pour le moment.</p>`; return; }
    const mode = p.get("objet") === "achat" ? "achat" : p.get("objet") === "mes" && mesMetiers.length ? "mes" : "moins", net = p.get("net") === "1";
    const { PAL, B, BD, recu, L, E, recuCout, recuPp } = logistiqueLue(doc, mode, net);
    /* Le trajet de chaque commission depuis la ville de départ du lecteur : x.t, null quand il n'est pas relevé. */
    const TJ = trajetsLus(doc);
    for (const x of L) x.t = (TJ && TJ.de(x.id)) || null;
    const reps = Object.keys(PAL).map(Number).sort((a, b) => a - b);
    /* Une adresse d'avant le correctif du 08/12/2026 (?palier=200) mène au même palier, à sa réputation d'aujourd'hui. */
    const palierLu = Number(p.get("palier")), palierAvant = reps.find((r) => BD[r] && BD[r].avant && BD[r].avant.reputation === palierLu);
    const palier = reps.includes(palierLu) ? palierLu : palierAvant || 0, zone = p.get("zone") || "";
    const CO = doc.correctif || null, unique = !!(CO && CO.unique), dateCO = CO && CO.date ? `${CO.date.slice(8, 10)}/${CO.date.slice(5, 7)}/${CO.date.slice(0, 4)}` : "";
    /* Commissions rendues (09/12/2026) : celles dont le lecteur a coché la case, gardées dans son navigateur
       (comRendues). Elles sortent des sommes et des comptes ; ?rendues=non les masque. Le suivi n'existe que si une
       commission ne se rend qu'une fois : rendue chaque jour, la case serait à refaire chaque matin. Cocher une case
       refait la liste sur place (surPlace) dans l'ordre déjà affiché (rangC par commission, rangG par groupe) : rien
       ne bouge sous le doigt, et une commission rendue ne passe après les autres qu'au prochain affichage de la page.
       nTout et nRend : les commissions de la sélection, et celles d'entre elles qui sont rendues. */
    const estRendue = (x) => unique && comRendues.has(x.id), masque = unique && p.get("rendues") === "non";
    let rangC = null, rangG = null, surPlace = false, nTout = 0, nRend = 0;
    const rang = (M, k) => M.has(k) ? M.get(k) : 1e9;
    const ordreDe = (c) => surPlace && rangC ? (a, b) => rang(rangC, a.id) - rang(rangC, b.id) : (a, b) => (estRendue(a) - estRendue(b)) || c(a, b);
    const compteC = () => `${fmtN(nTout)} commission${nTout > 1 ? "s" : ""}${nRend ? `, dont ${fmtN(nRend)} rendue${nRend > 1 ? "s" : ""}${masque ? ` (masquée${nRend > 1 ? "s" : ""})` : ""}` : ""}`;
    const rienDe = () => masque && nTout && nRend === nTout ? "Toutes les commissions de la sélection sont rendues, et masquées." : "Aucune commission ne correspond.";
    /* La case d'une commission : cochée une fois la commission rendue. Le dessin porte la case entière, à sa taille :
       elle reste une case chez un lecteur dont le navigateur sert encore l'ancienne feuille de style. */
    const dessinCase = (on) => `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="1.5" width="15" height="15" rx="4"/>${on ? '<path d="M5.2 9.4l2.7 2.7 5-5.6" stroke-width="2"/>' : ""}</svg>`;
    const caseR = (x) => {
      if (!unique) return "";
      const on = estRendue(x);
      return `<button type="button" class="lg-f" data-lgf="${x.id}" aria-pressed="${on}" aria-label="${esc(x.nom)} : commission rendue" title="${on ? "Rendue : un clic la remet à rendre" : "À cocher une fois la commission rendue"}">${dessinCase(on)}</button>`;
    };
    /* Regroupement : "" (une ligne par commission), "pnj" ou "zone" ; un regroupement a ses propres tris. */
    const groupe = p.get("vue") === "pnj" ? "pnj" : p.get("vue") === "zone" ? "zone" : "", TRIS = (groupe ? LG_TRIS_G : LG_TRIS).filter(([k]) => TJ || !LG_TJ.includes(k));
    const tri = TRIS.some(([k]) => k === p.get("tri")) ? p.get("tri") : "point";
    const presents = new Set(L.map((x) => x.m).filter(Boolean)), S = (p.get("metier") || "").split("-").filter((m) => presents.has(m));
    const metiers = [...presents].map((k) => [k, metierFr(k)]).sort((a, b) => a[1].localeCompare(b[1], "fr"));
    const mes = mesMetiers.filter((m) => presents.has(m)), memeChoix = (a, b) => a.length === b.length && a.every((m) => b.includes(m));
    const zones = [...new Set(L.map((x) => x.zone).filter(Boolean))].map((z) => [z, ZONES_FR[z] || z]).sort((a, b) => a[1].localeCompare(b[1], "fr"));
    const deduit = net ? ", pièces rendues déduites" : "";
    const MODES = [["", "moins", "le moins cher des deux"], ["achat", "achat", "acheté à l'hôtel"], ...(mesMetiers.length ? [["mes", "mes", "fabriqué avec mes métiers"]] : [])];
    const enVente = (x) => x.prix_src === "vente" ? `${fmtN(x.stock)} en vente` : "prix vendu, aucune en vente";
    const parJour = (x) => nb(x.vendus_j) && x.vendus_j > 0 ? `${fmtQ(x.vendus_j)} vendues par jour` : "";
    /* Une tuile par commission scellée : le point de réputation, ce qu'elle coûte à l'hôtel et l'objet demandé en moyenne ;
       le détail (coût attendu, stock, ventes, tirage) est dans la bulle de la tuile. */
    const tuileE = (s) => {
      const lien = `<a href="#/objet/${s.id}">${esc(lgNom(s.id))}</a>`;
      if (s.pp == null) return lgTuile(lien, LG_NC, nb(s.prix) ? "aucun objet demandé chiffré à ce relevé" : "jamais vue à cet hôtel des ventes");
      const plage = s.mini != null && s.maxi != null && s.maxi > s.mini ? `, de ${prixCourt(s.mini)} à ${prixCourt(s.maxi)}` : "";
      const bulle = `${prixTexte(s.attendu)} attendus pour ${fmtN(s.reputation)} points${deduit} : ${prixTexte(s.prix)} à l'hôtel (${[enVente(s), parJour(s)].filter(Boolean).join(", ")}), plus ${prixTexte(s.moy)} d'objet demandé en moyenne (une des ${fmtN(s.n)} commissions du palier au hasard${s.nc < s.n ? `, ${fmtN(s.nc)} chiffrées` : ""}${plage}). À vérifier en jeu.`;
      return lgTuile(lien, lgPoint(s.pp), `${esc(prixCourt(s.prix))} à l'hôtel, plus ${esc(prixCourt(s.moy))} d'objet demandé en moyenne`, bulle);
    };
    const tuileK = recuPp != null
      ? lgTuile("Le point de réputation par les caisses", lgPoint(recuPp), `reçu de livraison, ${fmtN(recu.reputation)} points pour ${esc(prixCourt(recuCout))} · <a href="#/caisses${net ? "?net=1" : ""}">Caisses détournées</a>`,
        `Reçu de livraison : ${fmtN(recu.faveur)} points de Faveur et la caisse la moins chère en vente, soit ${prixTexte(recuCout)} pour ${fmtN(recu.reputation)} points de réputation${deduit}. À vérifier en jeu.`)
      : lgTuile("Le point de réputation par les caisses", LG_NC, 'caisses non chiffrées à ce relevé · <a href="#/caisses">Caisses détournées</a>');
    const nRegl = [tri !== "point", S.length, zone, p.get("q"), mode !== "moins", net].filter(Boolean).length;
    const resume = [S.length ? S.map(metierFr).join(", ") : "", zone ? ZONES_FR[zone] || zone : "", `objet demandé ${MODES.find(([, k]) => k === mode)[2]}`, net ? "pièces rendues déduites" : "coût brut", TJ ? "départ : " + TJ.ville : ""].filter(Boolean).join(" · ");
    /* Le détail d'un trajet, dans la bulle de sa durée : l'accès, puis la monture. */
    const ACCES_T = { vol: " (point de vol)", zeppelin: " (zeppelin)", monture: " (à monture)" };
    const bulleT = (t) => `De l'hôtel des ventes (${TJ.ville}) à ${t.acces}${ACCES_T[t.moyen] || ""} : ${lgMin(t.min - t.sol, t.mesA)}${t.sol ? `, puis ${lgMin(t.sol, t.mesS)} à monture` : ""}. ${t.sur ? `Mesuré en jeu le ${dateCourt(t.mesS > t.mesA ? t.mesS : t.mesA)}.` : t.mesA || t.mesS ? "Mesuré en jeu en partie : le reste est une estimation." : "Estimation, à vérifier en jeu."}`;
    /* La durée se glisse à la fin de la première cellule d'une commission, à la suite de son lieu de remise. */
    const FIN_TETE = "</span></div></div></td>";
    const avecTrajet = (tete, x) => x.t && tete.endsWith(FIN_TETE)
      ? `${tete.slice(0, -FIN_TETE.length)} · <span class="lg-t" title="${esc(bulleT(x.t))}">${lgMin(x.t.min, x.t.sur)}</span>${FIN_TETE}` : tete;
    vue.innerHTML = `
      <div class="titre-page"><h1>Commissions</h1>${aide("commissions")}<p class="sous">${fmtN(L.length)} commissions d'artisan et ${fmtN(E.length)} commissions scellées, aux prix du relevé du ${esc(doc.photo || "jour")}</p></div>
      <p class="fv-intro">Une commission d'artisan ouvre une quête : livrer un objet fabriqué contre de la réputation (Durotar Supply and Logistics pour la Horde) et une bourse de pièces. Une commission scellée en révèle une, au hasard de son palier. ${unique ? `Depuis le correctif du ${esc(dateCO)}, chaque commission ne se rend plus qu'une fois (elle se rendait chaque jour) et rapporte davantage : ${reps.map((r) => fmtN(r)).join(", ")} points selon le palier.` : "Chaque commission se rend une fois par jour."} « Par PNJ » et « par zone » montrent où en rendre plusieurs d'un seul déplacement.</p>
      <div class="tuiles">
        ${E.map(tuileE).join("")}
        ${tuileK}
      </div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="Regroupement"><span class="puces-l">Voir</span>
          ${LG_VUES.map(([v, lib]) => lgPuce("data-lgv", v, v === groupe, lib)).join("")}</div>
        <div class="puces serre" role="group" aria-label="Palier"><span class="puces-l">Palier</span>
          ${lgPuce("data-lgp", "", !palier, "tous")}${reps.map((r) => lgPuce("data-lgp", r, r === palier, `${esc(PAL[r])}, ${fmtN(r)} points <span class="puce-n">${fmtN(L.filter((x) => x.reputation === r).length)}</span>`)).join("")}</div>
        ${unique ? '<div class="puces serre" role="group" aria-label="Commissions rendues" id="lg-fr"></div>' : ""}
        <span class="compte" id="lg-compte" role="status"></span>
      </div>
      ${pli("lg-filtres", `<b>Filtrer, trier, régler</b>${nRegl ? `<span class="pli-n">${fmtN(nRegl)}</span>` : ""}<span class="pli-r">${esc(resume)}</span>`, `<div class="barre">
        <label class="champ"><span>Tri</span><select id="lg-tri">${TRIS.map(([k, v]) => `<option value="${k}"${k === tri ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label class="champ"><span>Zone de remise</span><select id="lg-zone"><option value="">toutes les zones</option>${zones.map(([k, v]) => `<option value="${esc(k)}"${k === zone ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></label>
        <label class="champ large"><span>Filtrer</span><input type="search" id="lg-q" value="${esc(p.get("q") || "")}" placeholder="commission, objet, lieu ou zone"></label>
      </div>
      <div class="puces serre" role="group" aria-label="Métiers"><span class="puces-l">Métier</span>
        ${metiers.map(([k, v]) => lgPuce("data-lgm", esc(k), S.includes(k), `${esc(v)} <span class="puce-n">${fmtN(L.filter((x) => x.m === k).length)}</span>`)).join("")}
        <button type="button" class="puce" id="lg-tous" aria-pressed="${!S.length}">tous les métiers</button>
        ${mes.length && !memeChoix(S, mes) ? '<button type="button" class="puce" id="lg-mes" title="Ne garder que vos métiers mémorisés (réglage « Mes métiers »)">mes métiers</button>' : ""}</div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="Objet demandé"><span class="puces-l">Objet demandé ${aide("commissions")}</span>
          ${MODES.map(([v, k, lib]) => lgPuce("data-lgo", v, k === mode, lib)).join("")}</div>
        <div class="puces serre" role="group" aria-label="Pièces rendues"><span class="puces-l">Coût</span>
          ${lgPuce("data-lgn", "", !net, "brut")}${lgPuce("data-lgn", "1", net, "pièces rendues déduites")}</div>
        ${TJ ? `<div class="puces serre" role="group" aria-label="Ma ville de départ"><span class="puces-l">Départ ${aide("trajet")}</span>
          ${VILLES.map(([k, v]) => lgPuce("data-ville", k, k === maVille, v)).join("")}</div>` : ""}
      </div>`, !!p.get("q"))}
      <div id="lg-corps"></div>
      ${pli("lg-notes", "<b>Ce qui reste à vérifier en jeu</b><span>les valeurs hors prix viennent de l'addon WaylaidCost</span>", `
        <p>Réputation rendue, lieux de remise et bourses viennent de l'addon WaylaidCost (${esc(doc.source || "export de l'addon")}), relevés hors du jeu.</p>${CO ? `
        <p><b>Correctif du ${esc(dateCO)}.</b> D'après les notes de Blizzard : ${[...(unique ? ["une commission ne se rend plus qu'une fois (elle se rendait chaque jour)"] : []), ...reps.map((r) => `${esc(PAL[r])}, ${fmtN(r)} points${BD[r] && BD[r].avant ? ` (${fmtN(BD[r].avant.reputation)} auparavant)` : ""}${BD[r] && nb(BD[r].niveau) ? `, niveau ${fmtN(BD[r].niveau)} requis` : ""}`)].join(" ; ")}.${(CO.quetes || []).length ? ` S'y ajoutent, à faire une fois${CO.quetes_chez ? ` chez ${esc(CO.quetes_chez)}` : ""} : ${CO.quetes.map((q) => `« ${esc(q.nom)} » (après « ${esc(q.apres)} » ; ${esc(q.demande)} : ${fmtN(q.reputation)} points de réputation, ${fmtN(q.faveur)} points de Faveur et ${esc(q.recompense)})`).join(", puis ")}.` : ""} Le jeu ne montre pas encore d'un coup d'œil si une commission est déjà faite${unique ? " : cochez ici sa case une fois la commission rendue, la page la sort alors de ses sommes (la liste reste dans ce navigateur)" : ""}.${CO.url ? ` ${lienExt(CO.url, "Les notes de Blizzard")}` : ""}</p>` : ""}
        <p><b>Bourse de pièces.</b> Une commission rend aussi une bourse de pièces. La page en retient ${reps.map((r) => `${esc(prixCourt(B[r]))} pour ${fmtN(r)} points${BD[r] && nb(BD[r].min) && nb(BD[r].max) ? ` (rapports de joueurs : de ${esc(prixCourt(BD[r].min))} à ${esc(prixCourt(BD[r].max))})` : ""}`).join(", ")} : l'estimation de l'auteur de l'addon${reps.some((r) => BD[r] && nb(BD[r].plafond)) ? `${reps.some((r) => BD[r] && BD[r].avant) ? ", faite sur des rapports de joueurs d'avant le correctif. Blizzard annonce des bourses plus grosses depuis" : ". Blizzard annonce"} : ${reps.filter((r) => BD[r] && nb(BD[r].plafond)).map((r) => `jusqu'à ${esc(prixCourt(BD[r].plafond))} pour ${fmtN(r)} points${BD[r].avant && nb(BD[r].avant.plafond) ? ` (${esc(prixCourt(BD[r].avant.plafond))} auparavant)` : ""}`).join(", ")}${reps.some((r) => BD[r] && BD[r].avant) ? ". L'estimation est donc prudente" : ""}` : ""}. « Pièces rendues déduites » les retire du coût, avec les pièces du reçu.</p>
        <p><b>Commission scellée.</b> Le coût attendu suppose que chaque commission du palier a la même chance de sortir${unique ? ", celles que vous avez cochées « rendue » comprises : on ne sait pas si une commission scellée peut en révéler une déjà rendue" : ""}.</p>
        <p><b>Objet demandé.</b> La page suppose qu'un objet acheté à l'hôtel des ventes est accepté comme un objet fabriqué par vous. Sous chaque objet, ses deux prix : à l'hôtel (toutes les pièces demandées au moins cher en vente, s'il y en a assez) et fabriqué (le coût de fabrication de l'onglet Recettes, avec son métier). Un point marque celui que le coût retient ; l'autre porte l'écart : ce qu'il coûterait de plus (+) ou de moins (-).</p>
        <p><b>Par PNJ, par zone.</b> Un groupe additionne ses commissions chiffrées, telles que la sélection et les réglages les donnent${unique ? ", sans celles que vous avez cochées « rendue »" : ", toutes rendues le même jour"}. Le trajet n'entre pas dans ce coût.</p>${TJ ? `
        <p><b>Temps de trajet.</b> De l'hôtel des ventes de votre ville de départ (${esc(TJ.ville)}) jusqu'au PNJ, aller simple, retour à la pierre de foyer : la marche jusqu'au maître de vol ou au zeppelin, deux minutes d'attente moyenne par zeppelin, le vol, puis la monture. « ≈ » marque une estimation, tirée du réseau de transport de Classic : à vérifier en jeu. Par zone, le temps va du PNJ le plus proche au plus lointain, et le tour de la zone n'est pas compté.${TJ.sans.length ? ` Zones sans accès connu : ${esc(TJ.sans.map((z) => ZONES_FR[z] || z).join(", "))}.` : ""}</p>` : ""}
        <p><b>Reçu de livraison.</b> D'après l'addon, ${fmtN(recu.faveur)} points de Faveur et une caisse vide rendent ${fmtN(recu.reputation)} points de réputation et ${esc(prixCourt(recu.pieces))}, à partir du rang Amical. Il n'a jamais été vu à cet hôtel des ventes.</p>`)}`;
    $("#lg-tri").addEventListener("change", (e) => majHash({ tri: e.target.value === "point" ? "" : e.target.value }));
    $("#lg-zone").addEventListener("change", (e) => majHash({ zone: e.target.value }));
    D.surTri = (t) => majHash({ tri: t === "point" ? "" : t });
    /* Le réglage « Rendues » : leur compte et leur réputation, de quoi les masquer, de quoi tout décocher (en deux
       clics). Il se refait à chaque case cochée. */
    const majRendues = () => {
      const boiteR = $("#lg-fr");
      if (!boiteR) return;
      const faites = L.filter(estRendue), n = faites.length;
      boiteR.innerHTML = `<span class="puces-l">Rendues ${aide("rendues")}</span>` + (n
        ? `<span class="lg-fn">${fmtN(n)} sur ${fmtN(L.length)}, ${fmtN(faites.reduce((a, x) => a + x.reputation, 0))} points</span>${lgPuce("data-lgr", "", !masque, "affichées")}${lgPuce("data-lgr", "non", masque, "masquées")}<button type="button" class="lg-raz" id="lg-raz">tout décocher</button>`
        : `<span class="lg-fn">aucune : cochez la case d'une commission une fois rendue</span>`);
    };
    if ($("#lg-fr")) $("#lg-fr").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lgr]"), z = e.target.closest("#lg-raz");
      if (b) { majHash({ rendues: b.dataset.lgr }); return; }
      if (!z) return;
      if (z.dataset.ok !== "1") { z.dataset.ok = "1"; z.textContent = `confirmer : décocher les ${fmtN(L.filter(estRendue).length)}`; return; }
      comRendues.clear(); noterRendues();
      if (masque) majHash({ rendues: "" }); else rendre();
    });
    /* Cocher ou décocher une commission : la liste et le compte se refont sur place, la case garde le focus. */
    $("#lg-corps").addEventListener("click", (e) => {
      const b = e.target.closest("[data-lgf]");
      if (!b) return;
      const id = Number(b.dataset.lgf);
      if (comRendues.has(id)) comRendues.delete(id); else comRendues.add(id);
      noterRendues();
      surPlace = true; rendre(); surPlace = false;
      const c = $("#lg-corps").querySelector(`[data-lgf="${id}"]`);
      if (c) c.focus({ preventScroll: true });
    });
    vue.querySelectorAll("[data-lgp]").forEach((b) => b.addEventListener("click", () => majHash({ palier: b.dataset.lgp })));
    vue.querySelectorAll("[data-lgv]").forEach((b) => b.addEventListener("click", () => majHash({ vue: b.dataset.lgv })));
    vue.querySelectorAll("[data-lgo]").forEach((b) => b.addEventListener("click", () => majHash({ objet: b.dataset.lgo })));
    vue.querySelectorAll("[data-lgn]").forEach((b) => b.addEventListener("click", () => majHash({ net: b.dataset.lgn })));
    vue.querySelectorAll("[data-lgm]").forEach((b) => b.addEventListener("click", () => { const s = new Set(S); if (s.has(b.dataset.lgm)) s.delete(b.dataset.lgm); else s.add(b.dataset.lgm); majHash({ metier: [...s].sort((a, c) => a - c).join("-") }); }));
    $("#lg-tous").addEventListener("click", () => majHash({ metier: "" }));
    if ($("#lg-mes")) $("#lg-mes").addEventListener("click", () => majHash({ metier: [...mes].sort((a, c) => a - c).join("-") }));
    /* Tri : à valeur absente, la ligne passe après les autres ; à égalité, le point de réputation puis le nom. */
    const fin = (v) => v == null ? Infinity : v, parNom = (a, b) => a.nomC.localeCompare(b.nomC, "fr");
    const parPoint = (a, b) => (fin(a.pp) - fin(b.pp)) || parNom(a, b);
    const cmp = { point: parPoint, total: (a, b) => (fin(a.totalR) - fin(b.totalR)) || parPoint(a, b), commission: (a, b) => (fin(a.prix) - fin(b.prix)) || parPoint(a, b),
      objet: (a, b) => (fin(a.coutR) - fin(b.coutR)) || parPoint(a, b), trajet: (a, b) => (fin(a.t && a.t.min) - fin(b.t && b.t.min)) || parPoint(a, b), nom: parNom }[tri];
    const cols = entetes([{ t: "Commission", tri: "nom" }, { t: "La commission à l'hôtel", num: true, tri: "commission" }, { t: "L'objet demandé", num: true, tri: "objet" },
      { t: "Coût total", num: true, tri: "total" }, { t: "Le point de réputation", num: true, tri: "point", aide: "commissions" }], tri);
    /* Les deux façons d'obtenir l'objet demandé (09/12/2026) : à l'hôtel des ventes (toutes les pièces au moins cher en
       vente, s'il y en a assez) ou fabriqué (le coût de fabrication), et l'écart entre les deux. Rend { hotel, fab,
       metier, retenue, ecart, bulle } en HTML. retenue : la voie que le réglage « Objet demandé » compte dans le coût
       total ; ecart : ce que l'autre voie coûterait de plus (« + », le cas courant) ou de moins (« - », quand le
       réglage écarte la moins chère), à poser à la suite de son prix. */
    const voiesDe = (x) => {
      const a = nb(x.achat), f = nb(x.fab), d = a && f ? Math.abs(x.achat - x.fab) : null, moins = d ? (x.fab < x.achat ? "fab" : "achat") : null;
      const lie = (href, h) => href ? `<a href="${href}">${h}</a>` : h;
      const manque = x.stock_produit > 0 ? "pas assez en vente" : "aucun en vente";
      const hotel = a ? lie(D.parId.has(x.produit) ? `#/objet/${x.produit}` : "", pieces(x.achat)) : `<span class="nd">${manque}</span>`;
      const fab = f ? lie(x.spell != null ? `#/recette/${x.spell}` : "", pieces(x.fab)) : '<span class="nd">non chiffrable</span>';
      const metier = x.m ? `${metierFr(x.m)}${nb(x.niveau) ? NBSP + fmtN(x.niveau) : ""}` : "";
      const cher = !!moins && !!x.voieR && x.voieR !== moins, verbe = moins === "fab" ? "fabriquer" : "acheter";
      const ecart = d == null || !x.voieR ? "" : d === 0 ? '<span class="lg-e">même prix</span>'
        : `<span class="lg-e ${cher ? "moins" : "plus"}" title="${esc(`${verbe} coûte ${prixTexte(d)} de moins`)}">${cher ? "-" : "+"}${NBSP}${pieces(d)}</span>`;
      const part = d ? `, soit ${fmtN(100 * d / Math.max(x.achat, x.fab))}${NBSP}% de moins` : "";
      const bulle = `Acheté à l'hôtel : ${a ? prixTexte(x.achat) : manque}${x.stock_produit > 0 ? ` (${fmtN(x.stock_produit)} en vente au moins cher)` : ""} ; fabriqué : ${f ? prixTexte(x.fab) : "non chiffrable"}${f && metier ? ` (${metier}${x.fabrications > 1 ? `, ${fmtN(x.fabrications)} fabrications` : ""})` : ""}${d ? ` ; ${verbe} : ${prixTexte(d)} de moins${part}` : d === 0 ? " ; même prix" : ""}`;
      return { hotel, fab, metier, ecart, retenue: x.voieR || "", bulle };
    };
    /* Une ligne par commission : son nom et son lieu de remise, son prix à l'hôtel, l'objet qu'elle demande, le coût total
       et le point de réputation. */
    const ligne = (x) => {
      const lienP = x.voieR === "fab" && x.spell != null ? `#/recette/${x.spell}` : D.parId.has(x.produit) ? `#/objet/${x.produit}` : "";
      const voieT = x.voieR === "fab" ? `à fabriquer${x.fabrications > 1 ? `, ${fmtN(x.fabrications)} fabrications` : ""}` : x.voieR === "achat" ? "à acheter à l'hôtel" : "";
      const metierT = x.m ? `${metierFr(x.m)}${nb(x.niveau) ? " " + fmtN(x.niveau) : ""}` : "";
      const lieu = x.lieu ? (x.lieu_type === "pnj" && x.lieu_id ? lienExt(WHN(x.lieu_id), x.lieu) : esc(x.lieu)) + (x.zoneFr ? ` <span class="nd">(${esc(x.zoneFr)})</span>` : "") : x.zoneFr ? `${esc(x.zoneFr)} <span class="nd">(lieu précis non relevé)</span>` : "";
      /* le nom entier de la commission, tel qu'il se cherche à l'hôtel ; ce qui la distingue des autres ressort */
      const coupe = /^(.*?\s?:\s)(.+)$/.exec(x.nomC), nomH = coupe ? `<span class="lg-p">${esc(coupe[1])}</span>${esc(coupe[2])}` : esc(x.nomC);
      const tete = `<td class="c-objet"><div class="obj">${caseR(x)}<div><div class="nom-l"><a class="nom ${qcl(x.oc && x.oc.qual)}" href="#/objet/${x.id}"${x.oc && x.oc.en ? ` title="${esc(x.oc.en)}"` : ""}>${nomH}</a><span class="etq-f" title="${fmtN(x.reputation)} points de réputation">${esc(PAL[x.reputation] || "")}</span></div>${lieu ? `<span class="en">remise : ${lieu}</span>` : `<span class="en">lieu de remise non relevé</span>`}</div></div></td>`;
      const com = nb(x.prix) ? `${pieces(x.prix)}<span class="lg-s">${enVente(x)}${parJour(x) ? `<span class="lg-j"> · ${parJour(x)}</span>` : ""}</span>` : '<span class="nd">jamais vue</span>';
      const nomO = `${x.n > 1 ? fmtN(x.n) + NBSP + "× " : ""}${esc(x.nom)}`, sousO = [voieT, metierT].filter(Boolean).join(" · ");
      /* L'autre voie, sous celle que le coût retient : son prix, puis l'écart. */
      const V = voiesDe(x), deux = V.bulle;
      const autre = !x.voieR ? "" : x.voieR === "fab" ? `à l'hôtel ${V.hotel}` : `fabriqué ${V.fab}`;
      const obj = `<span class="lg-o">${lienP ? `<a href="${lienP}">${nomO}</a>` : nomO}</span>`
        + (nb(x.coutR) ? `<span class="fv-mg" data-m="coût">${pieces(x.coutR)}</span>` : `<span class="nc-r">${mode === "moins" ? "ni en vente ni chiffrable à fabriquer" : "pas assez en vente à l'hôtel"}</span>`)
        + (sousO ? `<span class="fv-rb">${esc(sousO)}</span>` : "")
        + (autre ? `<span class="fv-rb lg-alt">${autre}${V.ecart ? ` ${V.ecart}` : ""}</span>` : "");
      const tot = x.totalR != null ? `${pieces(x.totalR)}<span class="sec">${fmtN(x.reputation)} points${net && B[x.reputation] ? `, bourse de ${esc(prixCourt(B[x.reputation]))} déduite` : ""}</span>` : ND;
      return `<tr data-lien="#/objet/${x.id}"${x.pp == null || estRendue(x) ? ` class="${[x.pp == null ? "nc" : "", estRendue(x) ? "lg-ok" : ""].filter(Boolean).join(" ")}"` : ""}>${avecTrajet(tete, x)}<td class="c-a num" data-m="commission">${com}</td><td class="c-b num" title="${esc(deux)}">${obj}</td><td class="c-c num" data-m="total">${tot}</td><td class="c-tete num">${x.pp != null ? lgPoint(x.pp) : ND}</td></tr>`;
    };
    const garde = (x) => (!palier || x.reputation === palier) && (!S.length || S.includes(x.m)) && (!zone || x.zone === zone);
    let filtre = p.get("q") || "";
    /* Regroupées par PNJ ou par zone : un groupe vaut par la somme de ses commissions chiffrées, telles que la sélection
       et les deux réglages les donnent (chacune ne se rend qu'une fois depuis le 08/12/2026). Une commission dont le lieu n'est
       pas relevé reste à part, sous sa zone. Le trajet n'est pas compté. */
    const cleG = groupe === "zone" ? (x) => x.zone || "" : (x) => (x.lieu ? "l:" + (x.lieu_id || x.lieu) : "?") + "|" + (x.zone || "");
    const parNomG = (a, b) => a.nom.localeCompare(b.nom, "fr"), parPointG = (a, b) => (fin(a.pp) - fin(b.pp)) || parNomG(a, b);
    const cmpG = { point: parPointG, rep: (a, b) => (b.rep - a.rep) || parPointG(a, b),
      total: (a, b) => ((a.pp == null) - (b.pp == null)) || (a.total - b.total) || parPointG(a, b),
      trajet: (a, b) => (fin(a.tj) - fin(b.tj)) || parPointG(a, b),
      minute: (a, b) => ((a.ppm == null) - (b.ppm == null)) || ((b.ppm || 0) - (a.ppm || 0)) || parPointG(a, b), nom: parNomG }[tri] || parPointG;
    const grouper = (sel) => {
      const G = new Map();
      for (const x of sel) { const k = cleG(x); if (!G.has(k)) G.set(k, []); G.get(k).push(x); }
      return [...G.values()].map((v) => {
        /* Une commission rendue ne compte plus : ni dans la réputation et le coût du groupe, ni dans son trajet
           (aller : ce qu'il reste à rendre, ou tout le groupe quand tout est rendu). */
        const reste = v.filter((x) => !estRendue(x)), aller = reste.length ? reste : v;
        const ch = reste.filter((x) => x.totalR != null), rep = ch.reduce((a, x) => a + x.reputation, 0), total = ch.reduce((a, x) => a + x.totalR, 0), x0 = v[0];
        const nom = groupe === "zone" ? (x0.zoneFr || "Zone non relevée") : (x0.lieu || (x0.zoneFr ? "Lieu précis non relevé" : "Lieu de remise non relevé"));
        /* Le trajet du groupe va de son lieu le plus proche (tjMin) au plus lointain (tj) ; la réputation par minute
           compte le plus lointain. Si le trajet d'une de ses commissions manque, le groupe n'en a pas. */
        const ts = aller.map((x) => x.t).filter(Boolean), tj = ts.length === aller.length ? Math.max(...ts.map((t) => t.min)) : null;
        return { k: cleG(x0), v: v.slice().sort(ordreDe(parPoint)), x0, nom, n: v.length, nr: v.length - reste.length, fini: !reste.length, nch: ch.length, rep, total, pp: rep ? total / rep : null,
          pnj: [...new Map(v.filter((x) => x.lieu).map((x) => [x.lieu_id || x.lieu, x])).values()],
          ts, tj, tjMin: tj == null ? null : Math.min(...ts.map((t) => t.min)), tjM: ts.length > 0 && ts.every((t) => t.sur),
          acces: [...new Set(ts.map((t) => t.acces))], ppm: tj && rep ? rep / tj : null };
      }).sort(surPlace && rangG ? (a, b) => rang(rangG, a.k) - rang(rangG, b.k) : (a, b) => (a.fini - b.fini) || cmpG(a, b));
    };
    const lienPnj = (x) => x.lieu_type === "pnj" && x.lieu_id ? lienExt(WHN(x.lieu_id), x.lieu) : esc(x.lieu);
    /* La liste des commissions d'une zone, une ligne par commission : l'adresse courante, regroupement et tri en moins. */
    const versZone = (z) => { const q = new URLSearchParams(location.hash.split("?")[1] || ""); q.delete("vue"); q.delete("tri"); q.delete("q"); q.set("zone", z); return "#/commissions?" + q.toString(); };
    const colsG = entetes([{ t: groupe === "zone" ? "Zone" : "PNJ", tri: "nom" }, { t: unique ? "Réputation" : "Réputation par jour", num: true, tri: "rep" },
      ...(TJ ? [{ t: "Depuis " + TJ.ville, num: true, tri: "trajet", alt: { tri: "minute", t: "par minute", titre: "Trier par réputation par minute de trajet" }, aide: "trajet" }] : []), { t: "À rendre" },
      { t: "Coût total", num: true, tri: "total" }, { t: "Le point de réputation", num: true, tri: "point", aide: "commissions" }], tri);
    /* Une ligne par groupe : son nom, sa réputation, ses commissions (l'objet à apporter, ses deux prix, à l'hôtel et
       fabriqué, l'écart entre les deux, le coût et le point de chacune), son coût total et son point de réputation. */
    const ligneG = (g) => {
      const x0 = g.x0, unPalier = new Set(g.v.map((x) => x.reputation)).size === 1;
      const etq = unPalier ? `<span class="etq-f" title="${fmtN(x0.reputation)} points de réputation par commission">${esc(PAL[x0.reputation] || "")}</span>` : "";
      const zoneL = x0.zone ? `<a href="${esc(versZone(x0.zone))}" title="Les commissions de cette zone, une par ligne">${esc(x0.zoneFr)}</a>` : "";
      const coord = x0.lieu && nb(x0.x) && nb(x0.y) ? ` <span class="nd">(${fmtN(x0.x, 1)} ; ${fmtN(x0.y, 1)})</span>` : "";
      const nomH = groupe === "zone" ? (zoneL || esc(g.nom)) : (x0.lieu ? lienPnj(x0) : esc(g.nom));
      const par = groupe !== "zone" && g.tj != null ? ` · par ${esc(g.acces.join(", "))}` : "";
      const sous = groupe === "zone" ? (g.pnj.length ? `${fmtN(g.pnj.length)} PNJ` : "lieu de remise non relevé") : (zoneL ? zoneL + coord + par : "");
      /* Une commission à rendre : l'objet à apporter et ce qu'elle coûte en tout (la commission plus l'objet), puis
         ses deux voies l'une sous l'autre, prix alignés : à l'hôtel, fabriqué. Celle que le coût retient est marquée
         d'un point ; l'autre porte l'écart, et la fabrication son métier. Les « · » (.lg-x) ne se voient pas : ils
         gardent la liste lisible chez un lecteur dont le navigateur sert encore l'ancienne feuille de style. */
      const SEP = '<span class="lg-x"> · </span>';
      const une = (x) => {
        const V = voiesDe(x), on = (k) => V.retenue === k ? " on" : "", ec = (k) => V.ecart && V.retenue !== k ? ` ${V.ecart}` : "";
        const detail = x.totalR != null ? `Commission à l'hôtel : ${prixTexte(x.prix)} ; objet demandé (${x.voieR === "fab" ? "fabriqué" : "acheté à l'hôtel"}) : ${prixTexte(x.coutR)}${net && B[x.reputation] ? ` ; bourse de ${prixCourt(B[x.reputation])} déduite` : ""} ; ${fmtN(x.reputation)} points de réputation` : "";
        return `<div class="lg-r${x.pp == null ? " nc" : ""}${estRendue(x) ? " lg-ok" : ""}"><div class="lg-r1"><span class="lg-rc">${caseR(x)}<a class="lg-rn" href="#/objet/${x.id}" title="${esc(x.nomC)}">${x.n > 1 ? fmtN(x.n) + NBSP + "× " : ""}${esc(x.nom)}</a></span>${SEP}<span class="lg-rt"${detail ? ` title="${esc(detail)}"` : ""}>${x.pp != null ? `${pieces(x.totalR)}<span class="lg-rp">${SEP}${pieces(x.pp)}${NBSP}le point</span>` : "non chiffré"}</span></div>`
          + `<div class="lg-r2" title="${esc(V.bulle)}"><div class="lg-v${on("achat")}"><span class="lg-vl">à l'hôtel</span> <span class="lg-vp">${V.hotel}</span>${ec("achat")}</div>`
          + `<div class="lg-v${on("fab")}"><span class="lg-vl">fabriqué</span> <span class="lg-vp">${V.fab}</span>${ec("fab")}${V.metier ? `${SEP}<span class="lg-vm">${esc(V.metier)}</span>` : ""}</div></div></div>`;
      };
      /* Par zone, les commissions se rangent sous le PNJ qui les reçoit, le PNJ le moins cher au point d'abord. */
      const lots = new Map();
      if (groupe === "zone") for (const x of g.v) { const k = x.lieu ? String(x.lieu_id || x.lieu) : ""; if (!lots.has(k)) lots.set(k, []); lots.get(k).push(x); }
      const tjDe = (x) => x.t ? ` · <span class="lg-t" title="${esc(bulleT(x.t))}">${lgMin(x.t.min, x.t.sur)} par ${esc(x.t.acces)}</span>` : "";
      const chez = (x) => (x.lieu ? `chez ${lienPnj(x)}${nb(x.x) && nb(x.y) ? ` <span class="nd">(${fmtN(x.x, 1)} ; ${fmtN(x.y, 1)})</span>` : ""}` : "lieu précis non relevé") + tjDe(x);
      const rendues = groupe === "zone" && x0.zone ? [...lots.values()].map((xs) => `<div class="lg-rg"><div class="lg-rh">${chez(xs[0])}</div>${xs.map(une).join("")}</div>`).join("") : `<div class="lg-rg">${g.v.map(une).join("")}</div>`;
      const compte = `${fmtN(g.n)} commission${g.n > 1 ? "s" : ""}${g.nr && !g.fini ? `, dont ${fmtN(g.nr)} rendue${g.nr > 1 ? "s" : ""}` : ""}${g.nch < g.n - g.nr ? `, ${fmtN(g.nch)} chiffrée${g.nch > 1 ? "s" : ""}` : ""}`;
      const rep = `${g.fini ? '<span class="nd">tout est rendu</span>' : g.rep ? `${fmtN(g.rep)}<span class="u">${NBSP}points</span>` : LG_NC}<span class="lg-s">${compte}</span>`;
      const tot = g.pp != null ? `${pieces(g.total)}${net ? '<span class="sec">bourses déduites</span>' : ""}` : ND;
      /* Le trajet du groupe et sa réputation par minute ; la bulle détaille le trajet quand le groupe n'en a qu'un. */
      const duree = g.tj == null ? "" : g.tjMin < g.tj ? `${g.tjM ? "" : "≈" + NBSP}${fmtN(g.tjMin, 1)} à ${fmtN(g.tj, 1)}${NBSP}min` : lgMin(g.tj, g.tjM);
      const unTrajet = g.tj != null && g.tjMin === g.tj && g.acces.length === 1;
      const tjC = !TJ ? "" : `<td class="c-t num" data-m="depuis ${esc(TJ.ville)}"${unTrajet ? ` title="${esc(bulleT(g.ts[0]))}"` : ""}>${g.tj != null
        ? `${duree}<span class="lg-s">${g.ppm != null ? `${fmtQ(g.ppm)} points par minute` : g.fini ? "" : "réputation non chiffrée"}</span>` : '<span class="nd">trajet non relevé</span>'}</td>`;
      return `<tr${g.fini ? ' class="lg-fini"' : g.pp == null ? ' class="nc"' : ""}><td class="c-objet"><div class="obj"><div><div class="nom-l"><span class="nom">${nomH}</span>${etq}</div>${sous ? `<span class="en">${sous}</span>` : ""}</div></div></td><td class="c-a num" data-m="réputation">${rep}</td>${tjC}<td class="c-b"><div class="lg-rs">${rendues}</div></td><td class="c-c num" data-m="total">${tot}</td><td class="c-tete num">${g.pp != null ? lgPoint(g.pp) : ND}</td></tr>`;
    };
    /* Le compte d'un regroupement : le groupe le moins cher au point, puis ce que rend la sélection entière. */
    const rendreGroupes = (sel) => {
      const G = grouper(sel), nomG = groupe === "zone" ? "zone" : "PNJ", ch = sel.filter((x) => x.totalR != null && !estRendue(x)), mieux = G.filter((g) => g.pp != null).sort(parPointG)[0];
      if (!surPlace) { rangG = new Map(G.map((g, i) => [g.k, i])); rangC = new Map(G.flatMap((g) => g.v).map((x, i) => [x.id, i])); }
      $("#lg-corps").innerHTML = G.length ? `<div class="liste-cadre"><table class="liste fav com grp${TJ ? " tj" : ""}">${colsG}<tbody>${G.map(ligneG).join("")}</tbody></table></div>` : `<p class="rien">${rienDe()}</p>`;
      $("#lg-compte").textContent = `${fmtN(G.length)} ${nomG}${G.length > 1 && groupe === "zone" ? "s" : ""}, ${compteC()}`
        + (mieux ? ` ; le point le moins cher : ${prixTexte(mieux.pp)} (${mieux.nom})` : "")
        + (ch.length > 1 || (nRend && ch.length) ? ` ; ${nRend ? "reste à rendre" : "tout rendre"} : ${fmtN(ch.reduce((a, x) => a + x.reputation, 0))} points${unique ? "" : " par jour"} pour ${prixTexte(ch.reduce((a, x) => a + x.totalR, 0))}` : "");
    };
    /* Le compte suit la sélection (palier, métier, zone, texte) : la commission la moins chère au point, puis les dix. */
    const rendre = () => {
      const fq = norm(filtre.trim()), tout = L.filter((x) => garde(x) && (!fq || x.k.includes(fq))), sel = masque ? tout.filter((x) => !estRendue(x)) : tout;
      nTout = tout.length; nRend = tout.filter(estRendue).length;
      majRendues();
      if (groupe) { rendreGroupes(sel); return; }
      sel.sort(ordreDe(cmp));
      if (!surPlace) rangC = new Map(sel.map((x, i) => [x.id, i]));
      $("#lg-corps").innerHTML = sel.length ? `<div class="liste-cadre"><table class="liste fav com">${cols}<tbody>${sel.map(ligne).join("")}</tbody></table></div>` : `<p class="rien">${rienDe()}</p>`;
      const dix = sel.filter((x) => x.pp != null && !estRendue(x)).sort(parPoint).slice(0, 10);
      $("#lg-compte").textContent = compteC() + (dix.length ? ` ; la moins chère au point : ${prixTexte(dix[0].pp)}` : "")
        + (dix.length > 1 ? ` ; les ${fmtN(dix.length)} moins chères : ${fmtN(dix.reduce((a, x) => a + x.reputation, 0))} points pour ${prixTexte(dix.reduce((a, x) => a + x.totalR, 0))}` : "");
    };
    rendre();
    $("#lg-q").addEventListener("input", (e) => { filtre = e.target.value; noterParam("q", filtre.trim()); rendre(); });
  }

  /* « Caisses détournées » : la Faveur de marchand. Le point de Faveur de chaque caisse ; la moins chère au point est le
     cours du point de la page des plans en Faveur. Le reçu de livraison, qui change de la Faveur en réputation, fait le
     lien avec la page des commissions. */
  async function vueCaisses(p, vivant) {
    const vue = $("#vue");
    titre("Caisses détournées");
    vue.innerHTML = '<div class="titre-page"><h1>Caisses détournées</h1></div><p class="attente">Chargement…</p>';
    const doc = await chargerFacultatif("data/logistique.json");
    if (!vivant()) return;
    if (!doc) { vue.innerHTML = `<div class="titre-page"><h1>Caisses détournées</h1></div><p class="rien">Cette page n'est pas publiée pour le moment.</p>`; return; }
    const net = p.get("net") === "1", deduit = net ? ", pièces rendues déduites" : "";
    const { recu, L, K, mK, recuCout, recuPp } = logistiqueLue(doc, "moins", net);
    const mC = L.filter((x) => x.pp != null).sort((a, b) => (a.pp - b.pp) || (a.id - b.id))[0] || null, nK = K.filter((c) => c.pf != null).length;
    vue.innerHTML = `
      <div class="titre-page"><h1>Caisses détournées</h1>${aide("caisses")}<p class="sous">${K.length ? `${fmtN(K.length)} caisses détournées, aux prix du relevé du ${esc(doc.photo_caisses || doc.photo || "jour")}` : "non chiffrées à ce relevé"}</p></div>
      <p class="fv-intro">Une caisse détournée se remplit avec un lot d'objets, au choix parmi ceux qu'elle accepte, et se remet contre de la Faveur de marchand, la monnaie des <a href="#/faveur">plans en Faveur</a>. Le coût d'une remise est la caisse au moins cher en vente plus son lot le moins cher.</p>
      <div class="tuiles lg-k">
        ${lgTuile(net ? "Le point de Faveur le moins cher" : `Cours du point de Faveur ${aide("faveur")}`, mK ? lgPoint(Math.floor(mK.pf)) : LG_NC, mK ? `<a href="#/objet/${mK.id}">${esc(mK.nom)}</a> : ${esc(prixTexte(mK.remiseR))} pour ${fmtN(mK.faveur)} points${deduit} · <a href="#/faveur">ce que la Faveur achète</a>` : "aucune caisse chiffrée au dernier relevé")}
        ${lgTuile(`Le point de réputation par les caisses ${aide("caisses")}`, recuPp != null ? lgPoint(recuPp) : LG_NC, recuPp != null ? `reçu de livraison : ${fmtN(recu.faveur)} points de Faveur et la caisse la moins chère en vente, soit ${esc(prixTexte(recuCout))} pour ${fmtN(recu.reputation)} points${deduit} ${AVJ}${mC ? ` · par une commission : dès ${esc(prixCourt(mC.pp))} le point, <a href="#/commissions${net ? "?net=1" : ""}">Commissions</a>` : ""}` : "caisses non chiffrées à ce relevé")}
      </div>
      <div class="barre">
        <div class="puces serre" role="group" aria-label="Pièces rendues"><span class="puces-l">Coût</span>
          ${lgPuce("data-lgn", "", !net, "brut")}${lgPuce("data-lgn", "1", net, "pièces rendues déduites")}</div>
        <span class="compte" role="status">${K.length ? `${fmtN(nK)} caisse${nK > 1 ? "s" : ""} chiffrée${nK > 1 ? "s" : ""} au point sur ${fmtN(K.length)}` : ""}</span>
      </div>
      <div id="lg-caisses"></div>
      ${pli("lg-notes-k", "<b>Ce qui reste à vérifier en jeu</b><span>les valeurs hors prix viennent de l'addon WaylaidCost</span>", `
        <p>Lots des caisses, Faveur de base et reçu de livraison viennent de l'addon WaylaidCost (${esc(doc.source || "export de l'addon")}), relevés hors du jeu.</p>
        <p><b>Caisses.</b> La Faveur de base du palier artisan n'est pas connue : ses caisses ne sont pas chiffrées au point. Un bonus de performance peut augmenter la Faveur rendue.${doc.faveur_note ? " " + esc(doc.faveur_note) : ""}</p>
        <p><b>Pièces rendues.</b> Une caisse remise et le reçu rendent aussi quelques pièces : « pièces rendues déduites » les retire du coût.</p>
        <p><b>Reçu de livraison.</b> D'après l'addon, ${fmtN(recu.faveur)} points de Faveur et une caisse vide rendent ${fmtN(recu.reputation)} points de réputation et ${esc(prixCourt(recu.pieces))}, à partir du rang Amical. Il n'a jamais été vu à cet hôtel des ventes.</p>`)}`;
    vue.querySelectorAll("[data-lgn]").forEach((b) => b.addEventListener("click", () => majHash({ net: b.dataset.lgn })));
    /* Une ligne par caisse : la caisse à l'hôtel, son lot le moins cher, la remise, le point de Faveur. */
    const cols = entetes([{ t: "Caisse détournée" }, { t: "La caisse à l'hôtel", num: true }, { t: "Le lot le moins cher", num: true }, { t: "Coût de la remise", num: true }, { t: "Le point de Faveur", num: true, aide: "faveur" }], "");
    const lotTexte = (l) => `${fmtN(l[0])}${NBSP}× ${lgNom(l[1])}${l[3] === "marchand" ? " (marchand)" : ""}`;
    const ligne = (c) => {
      const l = c.lotR, n = (c.lots || []).length;
      const autres = (c.lots || []).filter((x, i) => i !== c.lot).map((x) => `${lotTexte(x)} : ${nb(x[4]) ? prixTexte(x[4]) : "non chiffré"}`).join(" ; ");
      const tete = `<td class="c-objet"><div class="obj"><div><div class="nom-l"><a class="nom ${qcl(c.o && c.o.qual)}" href="#/objet/${c.id}">${esc(c.nom)}</a><span class="etq-f">${esc(c.palier || "")}</span></div><span class="en">${fmtN(n)} lot${n > 1 ? "s" : ""} au choix${nb(c.vendus_j) && c.vendus_j > 0 ? ` · ${fmtQ(c.vendus_j)} vendues par jour` : ""}</span></div></div></td>`;
      const prix = nb(c.prix) ? `${pieces(c.prix)}<span class="sec">${fmtN(c.stock)} en vente</span>` : '<span class="nd">aucune en vente</span>';
      const lot = l && nb(l[4]) ? `<span class="fv-mg" data-m="lot">${pieces(l[4])}</span><span class="fv-rb">${esc(lotTexte(l))}</span>` : '<span class="nc-r">aucun lot chiffrable</span>';
      const rem = c.remiseR != null ? `${pieces(c.remiseR)}<span class="sec">${c.faveur ? `pour ${fmtN(c.faveur)} Faveur` : "Faveur du palier inconnue"}${net && c.pieces ? `, ${esc(prixCourt(c.pieces))} rendus` : ""}</span>` : ND;
      return `<tr data-lien="#/objet/${c.id}"${c.pf == null ? ' class="nc"' : ""}>${tete}<td class="c-a num" data-m="caisse">${prix}</td><td class="c-b num"${autres ? ` title="${esc("Autres lots : " + autres)}"` : ""}>${lot}</td><td class="c-c num" data-m="remise">${rem}</td><td class="c-tete num">${c.pf != null ? lgPoint(Math.floor(c.pf)) : ND}</td></tr>`;
    };
    $("#lg-caisses").innerHTML = K.length ? `<div class="liste-cadre"><table class="liste fav">${cols}<tbody>${K.map(ligne).join("")}</tbody></table></div>`
      : `<p class="rien">L'analyse du relevé ne chiffre aucune caisse pour le moment : le cours du point de Faveur de la page « Plans en Faveur » fait foi.</p>`;
  }

  // ------------------------------------------------------------------------ routage
  /* Cinq onglets par intention (05/12/2026) : chaque page appartient à un onglet de la barre, et les onglets qui
     réunissent plusieurs pages les montrent dans une rangée de sous-rubriques, sous l'en-tête. Les adresses n'ont pas
     changé : #/farm, #/classement, #/faveur, #/anomalies et les autres mènent aux mêmes pages qu'avant. */
  const ONGLET = { accueil: "accueil", farm: "vendre", "mes-objets": "vendre", classement: "vendre", objet: "vendre", recherche: "vendre",
    artisanat: "fabriquer", recette: "fabriquer", faveur: "fabriquer", commissions: "fabriquer", caisses: "fabriquer", tension: "tension", profil: "profil", marche: "profil", anomalies: "profil", methode: "profil" };
  const SOUS = {
    vendre: [["farm", "#/farm", "Ce que je ramasse"], ["mes-objets", "#/mes-objets", "Favoris"], ["classement", "#/classement", "Tout"]],
    fabriquer: [["artisanat", "#/artisanat", "Recettes"], ["faveur", "#/faveur", "Plans en Faveur"], ["commissions", "#/commissions", "Commissions"], ["caisses", "#/caisses", "Caisses détournées"]],
    profil: [["profil", "#/profil", "Profil"],["marche", "#/marche", "Le marché"], ["anomalies", "#/anomalies", "Anomalies"], ["methode", "#/methode", "Méthode"]],
  };
  function majSous(vue) {
    /* « Commissions » et « Caisses détournées » n'ont pas de lien quand elles ne sont pas publiées (clé logistique de meta.json à false). */
    const el = $("#sous"), liens = (SOUS[ONGLET[vue]] || []).filter(([k]) => (k !== "commissions" && k !== "caisses") || !(D.meta && D.meta.logistique === false));
    if (!el) return;
    /* la fiche d'un objet, une recette et les résultats d'une recherche portent leur propre lien de retour */
    if (!liens.some(([k]) => k === vue)) { el.hidden = true; el.innerHTML = ""; return; }
    el.innerHTML = liens.map(([k, h, t]) => `<a href="${h}"${k === vue ? ' class="actif" aria-current="page"' : ""}>${t}</a>`).join("");
    el.hidden = false;
    const actif = el.querySelector(".actif");
    if (actif && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, actif.offsetLeft - 16);
  }
  let cheminCourant = null;
  async function router() {
    const brut = location.hash.replace(/^#/, "") || "/accueil";
    const [chemin, qs] = brut.split("?"), p = new URLSearchParams(qs || ""), parts = chemin.split("/").filter(Boolean);
    /* « Caisses et commissions » (#/logistique) est devenue deux pages le 06/12/2026 : son adresse mène aux commissions, réglages gardés. */
    if (parts[0] === "logistique") { location.replace("#/commissions" + (qs ? "?" + qs : "")); return; }
    const connues = ["accueil", "marche", "classement", "objet", "artisanat", "recette", "faveur", "commissions", "caisses", "farm", "recherche", "mes-objets", "profil", "methode", "tension", "anomalies"];
    const vue = connues.includes(parts[0]) ? parts[0] : "accueil";
    const groupe = ONGLET[vue] || "accueil";
    $$(".nav a").forEach((a) => { const on = a.dataset.vue === groupe; a.classList.toggle("actif", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    majSous(vue);
    const focusId = document.activeElement && document.activeElement.id, change = chemin !== cheminCourant;
    cheminCourant = chemin;
    /* Le texte cherché ne reste dans le champ que sur la page de ses résultats (05/12/2026). */
    if (change && vue !== "recherche" && focusId !== "q") { const champ = $("#q"); if (champ && champ.value) champ.value = ""; }
    if (change) plis.clear();
    D.graphiques = []; D.surTri = null; D.rafraichir = null;
    fermerAide(); info.hidden = true;
    if (change) window.scrollTo(0, 0);
    const jeton = ++D.jeton, vivant = () => jeton === D.jeton;
    try {
      if (VUES_COURBES.includes(vue) && !D.courbesLues) { $("#vue").innerHTML = '<p class="attente">Chargement…</p>'; await avecCourbes(); }
      if (!vivant()) return;
      if (vue === "objet") await vueObjet(Number(parts[1]), p, vivant);
      else if (vue === "classement") await vueClassement(p, vivant);
      else if (vue === "artisanat") await vueArtisanat(p, vivant);
      else if (vue === "recette") await vueRecette(Number(parts[1]), vivant);
      else if (vue === "faveur") await vueFaveur(p, vivant);
      else if (vue === "commissions") await vueCommissions(p, vivant);
      else if (vue === "caisses") await vueCaisses(p, vivant);
      else if (vue === "tension") await vueTension(p, vivant);
      else if (vue === "anomalies") await vueAnomalies(p, vivant);
      else if (vue === "farm") await vueFarm(p, vivant);
      else if (vue === "recherche") vueRecherche(p.get("q") || "");
      else if (vue === "mes-objets") vueMesObjets();
      else if (vue === "profil") vueProfil();
      else if (vue === "methode") await vueMethode(vivant);
      else if (vue === "marche") vueMarche();
      else await vueAccueil(vivant);
    } catch (e) {
      if (vivant()) $("#vue").innerHTML = `<div class="titre-page"><h1>Erreur</h1></div><p class="attente">${esc(e.message || e)}</p>`;
    }
    if (!vivant()) return;
    majEpingles();
    if (!change && focusId && focusId !== "q") { const el = document.getElementById(focusId); if (el && el !== document.activeElement) el.focus({ preventScroll: true }); }
  }
  async function demarrer() {
    try {
      const [meta, index, bis, camps, etoiles] = await Promise.all([charger("data/meta.json"), charger("data/objets.json"), chargerFacultatif("data/bis.json"), chargerFacultatif("data/camps.json"), chargerFacultatif("data/etoiles.json")]);
      D.meta = meta;
      D.bis = bisLu(bis);
      D.campObj = campObjLu(camps);
      D.etoiles = etoilesLu(etoiles);
      D.index = tab(index.colonnes, index.lignes).map(objetDe);
      D.parId = new Map(D.index.map((o) => [o.id, o]));
    } catch (e) {
      $("#vue").innerHTML = `<div class="titre-page"><h1>Données indisponibles</h1></div><p class="attente">${esc(e.message || e)}</p>`;
      return;
    }
    majFraicheur();
    D.horloge = setInterval(majFraicheur, 60000);
    $("#pied").innerHTML = `Hôtel des ventes de la Horde, WoW Forever. Ventes estimées d'après les photos horaires de l'API Battle.net depuis le ${esc(dateFr(D.meta.premier_jour))}. <a href="#/methode">Méthode et sources</a>`;
    brancherRecherche();
    window.addEventListener("hashchange", router);
    router();
  }
  demarrer();
})();
