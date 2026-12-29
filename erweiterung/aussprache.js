// Bereitet einen Satz fürs Vorlesen vor. Der sichtbare Text bleibt gleich.
// Aus Ziffern machen manche Stimmen (Piper) einzeln betonte Stücke: "zwei tausend sieben und zwanzig".
// Ausgeschrieben klingen Zahlen flüssig. Die Leerzeichen sind Absicht: In einem Wort spricht die Stimme "vier" wie "wier".
//   sicher ein Jahr:     1954 -> "neunzehn vierundfünfzig", 2027 -> "zwanzig siebenundzwanzig"
//   vielleicht ein Jahr: 1954 -> "neunzehnhundert vierundfünfzig", das stimmt auch für Mengen
//   Maße, Nummern:       1326 m -> "eintausend dreihundert sechsundzwanzig m"
(() => {
  const ONES = ["", "ein", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf", "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
  const TENS = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
  const below100 = (n) => (n === 1 ? "eins" : n < 20 ? ONES[n] : (n % 10 ? ONES[n % 10] + "und" : "") + TENS[Math.floor(n / 10)]);
  const hundreds = (y) => ONES[Math.floor(y / 100)] + "hundert" + (y % 100 ? " " + below100(y % 100) : "");
  const below1000 = (n) => (n < 100 ? below100(n) : ONES[Math.floor(n / 100)] + "hundert" + (n % 100 ? " " + below100(n % 100) : ""));
  const cardinal = (n) => (n < 1000 ? below1000(n) : (Math.floor(n / 1000) === 1 ? "ein" : below1000(Math.floor(n / 1000)).replace(/eins$/, "ein")) + "tausend" + (n % 1000 ? " " + below1000(n % 1000) : ""));
  const ordinal = (n) => (n >= 100 ? ONES[Math.floor(n / 100)] + "hundert" + (n % 100 ? " " + ordinal(n % 100) : "st") : { 1: "erst", 3: "dritt", 7: "siebt", 8: "acht" }[n] || below100(n) + (n < 20 ? "t" : "st"));
  // "am 29." -> neunundzwanzigsten, "der 29." -> neunundzwanzigste, sonst neunundzwanzigster
  const ending = (before) => (/(?:^|[^\p{L}])(?:in|auf|seit|nach|vor|mit|bei|zu|von|aus|ab|an)[\s\u00a0]+der[\s\u00a0]*$/iu.test(before) || /(?:^|[^\p{L}])(?:am|vom|zum|beim|im|dem|den|des|bis|ab|seit|nach|vor|zwischen|und|von)[\s\u00a0]*$/iu.test(before) ? "en" : /(?:^|[^\p{L}])(?:der|die|das|dieser)[\s\u00a0]*$/iu.test(before) ? "e" : "er");
  // Lange Form, sie stimmt für Jahre und für Mengen
  const longYear = (y) => (y < 2000 ? hundreds(y) : cardinal(y));
  // Kurze Form wie gewünscht. "neunzehn vier" für 1904 und "zwanzig sieben" für 2007 sagt niemand.
  const year = (y) => (y % 100 < 10 || y >= 2100 ? longYear(y) : (y < 2000 ? ONES[Math.floor(y / 100)] : "zwanzig") + " " + below100(y % 100));

  const MONTH = "(?:Januar|Jänner|Februar|Feber|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Jan\\.|Jän\\.|Feb\\.|Apr\\.|Aug\\.|Sept?\\.|Okt\\.|Nov\\.|Dez\\.)";
  const UNIT = /^[\s\u00a0\u202f]?(?:[°%€$£²³]|(?:km|m|cm|mm|kg|g|mg|t|l|hl|ha|PS|kW|MW|GW|kWh|W|V|Hz|kHz|MHz|GHz|MB|GB|TB|kB|px|kcal|kJ|hPa|bar|ü|n\. ?m|Einw|EUR|Uhr|Euro|Cent|Dollar|Mark|Kronen|Gulden|Schilling|Franken|Taler|Pfund|Meter|Metern|Kilometern?|Zentimetern?|Millimetern?|Quadrat\p{L}+|Kubik\p{L}+|Hektar|Liter|Kilo\p{L}*|Gramm|Tonnen|Grad|Prozent|Watt|Volt|Stück|Seiten|Stunden|Minuten|Sekunden|Tagen?|Wochen|Monaten?|Jahren?|Mal|Punkten?)(?![\p{L}\d]))/u;
  const NUMBER = /(?:Nr\.|Nummer|No\.|§|Art\.|Artikel|Seite|S\.|PLZ|Postleitzahl:?|Tel\.?|Telefon:?|ISBN|KV|[€$£#+])[\s\u00a0]*$/u;
  const STRONG = new RegExp("(?:^|[^\\p{L}])(?:Jahr|Jahre|Jahres|Jahren|Jahrgang|anno|Anno|seit|Seit|Frühjahr|Frühling|Sommer|Herbst|Winter|Ostern|Pfingsten|Weihnachten|Silvester|Anfang|Mitte|Ende|geboren|gestorben|\\d{1,2}\\. ?\\d{1,2}\\.|" + MONTH + ")[\\s\\u00a0]*$|[*†©][\\s\\u00a0]*$", "u");
  const AMOUNT = /(?:^|[^\p{L}])(?:mit|rund|etwa|ca\.|circa|zirka|fast|über|unter|knapp|gut|als|insgesamt|nur|mindestens|höchstens|maximal|zusammen|ungefähr|je|pro|jeweils|weitere)[\s\u00a0]*$|:[\s\u00a0]*$/iu;
  // Eigenschaftswörter enden auf e, en, er … und stehen vor einer Menge: "1250 neue Stellen". Nach einem Jahr geht es
  // mit anderen Wörtern weiter ("1910 war …") oder auf das Wort folgt kein Hauptwort ("1791 verbesserte sich …").
  const GOES_ON = /^[\s\u00a0]+(?:(?:der|die|das|des|dem|den|eine?[mnrs]?|er|sie|es|wurden?|werden|waren|hatten?|haben|kamen|sollt?en|wollt?en|müssen|mussten|können|konnten|dürfen|durften|gelten|galten|fehlen|fehlten|seine|ihre|ohne|unter|über|wieder|aber|sowie)(?!\p{L})|(?!und(?!\p{L})|oder(?!\p{L}))(?!\p{Ll}*e[mnrs]?(?!\p{L}))\p{Ll}|(?!und(?!\p{L})|oder(?!\p{L}))\p{Ll}+[\s\u00a0]+(?!und(?!\p{L})|oder(?!\p{L}))(?!\p{Ll}*e[mnrs]?[\s\u00a0]+\p{Lu})[\p{Ll}\d]|(?:und|oder)[\s\u00a0]+(?:1[1-9]|20)\d\d(?!\d|[\s\u00a0]+\p{Lu}|[\s\u00a0]+\p{Ll}*e[mnrs]?[\s\u00a0]+\p{Lu})|\p{Ll}+\s*(?:[.,;:!?)]|$))/u;

  function classify(before, after) {
    if (NUMBER.test(before) || UNIT.test(after)) return "number";
    if (/^[\s\u00a0]+Wien(?!\p{L})/u.test(after)) return "number"; // Postleitzahl
    if (STRONG.test(before) || (!before.trim() && /^:/.test(after))) return "year";
    if (/[(\[][^()]*$/.test(before) && /^\s*[)\];,]/.test(after)) return "year";
    if (/^[\s\u00a0]+(?:v|n)\. ?Chr/.test(after)) return "year";
    if (AMOUNT.test(before)) return "maybe";
    if (GOES_ON.test(after)) return "year";
    if (/(?:^|[^\p{L}])(?:die|der|den)[\s\u00a0]*$/iu.test(before)) return "maybe";
    // Am Ende eines Satzteils: "Die Kirche wurde 1863."
    if (/[\p{L}),][\s\u00a0]+$/u.test(before) && /^(?:[.,;:!?)"“»]|[\s\u00a0]+\(|\s*$)/.test(after)) return "year";
    return "maybe";
  }

  const NO_WORDS = /(?:PLZ|Postleitzahl:?|Tel\.?|Telefon:?|Fax:?|ISBN|IBAN|Konto)[\s\u00a0]*$/iu;
  const RANGE_END = "(?:(1[1-9]\\d\\d|20\\d\\d)|(\\d\\d))(?![\\d\\p{L}]|[.,]\\d)";
  const FIND = new RegExp("(?<![\\p{L}\\d,:/+§#–-]|\\d[.\\u00a0\\u202f ])(1[1-9]\\d\\d|20\\d\\d)(?:(er[ns]?)(?!\\p{L})|(\\s?[–—-]\\s?|/)" + RANGE_END + "|(?![\\d\\p{L}]|[.,:]\\d|/|[–—-]\\d))", "gu");
  // Datum wie 28.12.1954, 28. 12. 1954 oder "am 28.12."
  const DATE = /(?<![\d.,:/])(0?[1-9]|[12]\d|3[01])\.\s?(0?[1-9]|1[0-2])\.(?:(\s?)(1[1-9]\d\d|20\d\d)(?![\d\p{L}]|[.,]\d)|(?!\s?\d))/gu;
  // "29. Dezember", "15. Jahrhundert". Nach dem Punkt macht die Stimme sonst eine Pause wie am Satzende.
  const ORDINAL = new RegExp("(?<![\\p{L}\\d.,:/–-])(\\d{1,3})\\.(?=[\\s\\u00a0]?(?:" + MONTH + "|Jahrhunderts?(?!\\p{L}))|(?<=(?:^|[^\\p{L}])(?:[Aa]m|[Vv]om|[Zz]um|[Bb]eim|[Ii]m|[Dd]e[mnrs]|[Dd]ie|[Dd]as)[\\s\\u00a0]\\d{1,3}\\.)[\\s\\u00a0]\\p{Lu}\\p{Ll})", "gu");
  const COUNT = /(?<![\p{L}\d.,:/+#–−-]|\d[\s\u00a0\u202f])([1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d{1,5})(?:[\s\u00a0]?–[\s\u00a0]?([1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d{0,5}))?(?![\d\p{L}]|[.,:/–]\d|[\s\u00a0\u202f]\d{2,}|[-–]\d|\.\s+\p{L})/gu;

  // "17.04 Uhr" klingt wie "siebzehn Uhr vier", "20:00 Uhr" wie "zwanzig Uhr"
  const TIME = /(?<![\d.,:])([01]?\d|2[0-4])[.:]([0-5]\d)[\s\u00a0]Uhr(?!\p{L})/gu;
  const oneHour = (h) => (h === 0 ? "null" : h === 1 ? "ein" : below100(h));

  // Ausspracheliste für einzelne Wörter: Muster und Sprechtext. Weitere Wünsche einfach als Zeile anfügen.
  const WORDS = [
    // "news.ORF.at" klingt wie "news O R F A T"
    [/(?<![\p{L}\d])((?:[\p{L}\d-]+\.)*)ORF(?!\p{L})/giu, (m) => (m[1] || "").replace(/\./g, " ") + "O R F"],
    // Webadressen: "derstandard.at" klingt wie "derstandard A T"
    [/(?<=[\p{L}\d-]{2})\.at(?![\p{L}\d-]|\.\p{L})/giu, () => " A T"],
  ];

  // Liefert den Sprechtext und toSource(), das eine Stelle darin auf die Stelle im sichtbaren Satz zurückführt.
  globalThis.lesehilfeAussprache = (text) => {
    const edits = [];
    for (const [pattern, say] of WORDS) for (const m of text.matchAll(pattern)) {
      const to = m.index + m[0].length;
      edits.push({ from: m.index, to, say: say(m) + (/^\d/.test(text.slice(to)) ? " " : "") });
    }
    for (const m of text.matchAll(TIME)) edits.push({ from: m.index, to: m.index + m[0].length, say: oneHour(Number(m[1])) + " Uhr" + (Number(m[2]) ? " " + below100(Number(m[2])) : "") });
    const free = (from, to) => !edits.some((e) => e.from < to && from < e.to);
    for (const m of text.matchAll(DATE)) {
      const before = text.slice(0, m.index), end = ending(before);
      if (!m[4] && !/(?:^|[^\p{L}])(?:am|vom|zum|bis|ab|dem|den|der|seit)[\s\u00a0]*$/iu.test(before)) continue;
      edits.push({ from: m.index, to: m.index + m[0].length, say: ordinal(Number(m[1])) + end + " " + ordinal(Number(m[2])) + end + (m[4] ? " " + year(Number(m[4])) : "") });
    }
    for (const m of text.matchAll(ORDINAL)) {
      const n = Number(m[1]), before = text.slice(0, m.index);
      if (n < 1 || !free(m.index, m.index + m[0].length)) continue;
      const end = ending(before);
      const century = /^\s?Jahrh/.test(text.slice(m.index + m[0].length));
      edits.push({ from: m.index, to: m.index + m[0].length, say: ordinal(n) + (century && end === "er" ? "es" : end) });
    }
    for (const m of text.matchAll(FIND)) {
      const from = m.index, to = from + m[0].length, y = Number(m[1]);
      const before = text.slice(0, from), after = text.slice(to);
      if (NO_WORDS.test(before)) continue;
      const [, , decade, dash, long, short] = m;
      let say = "";
      if (decade) say = year(y) + decade;
      else if (dash) {
        const end = long ? Number(long) : Number(short);
        // Bereich, sonst zum Beispiel eine Teilenummer oder "1500–1800 m"
        if (NUMBER.test(before) || UNIT.test(after) || (long ? end <= y : end <= y % 100 && end !== 0)) continue;
        const last = !long ? below100(end) : year(end);
        if (!long && end === 0) say = "";
        else say = year(y) + (dash === "/" ? " " : " bis ") + last;
      } else {
        const kind = classify(before, after);
        say = kind === "year" ? year(y) : kind === "maybe" ? longYear(y) : cardinal(y);
      }
      if (say && free(from, to)) edits.push({ from, to, say });
    }
    for (const m of text.matchAll(COUNT)) {
      const from = m.index, to = from + m[0].length, a = Number(m[1].replace(/\./g, "")), b = m[2] ? Number(m[2].replace(/\./g, "")) : 0;
      if (!free(from, to) || NO_WORDS.test(text.slice(0, from)) || (b ? b <= a : a < 21)) continue;
      edits.push({ from, to, say: cardinal(a) + (b ? " bis " + cardinal(b) : "") });
    }
    edits.sort((a, b) => a.from - b.from);
    let spoken = "", pos = 0;
    for (const e of edits) {
      spoken += text.slice(pos, e.from);
      e.start = spoken.length;
      spoken += e.say;
      e.end = spoken.length;
      pos = e.to;
    }
    spoken += text.slice(pos);
    const toSource = (index) => {
      let shift = 0;
      for (const e of edits) {
        if (index < e.start) break;
        if (index < e.end) return e.from; // mitten in der Jahreszahl
        shift = e.to - e.end;
      }
      return index + shift;
    };
    return { text: spoken, toSource, edits };
  };
})();
