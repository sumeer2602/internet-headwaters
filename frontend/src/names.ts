// Short, human operator names for graph labels.
const SUFFIX = new Set([
  "limited", "ltd", "ltd.", "pvt", "pvt.", "private", "inc", "inc.", "llc", "l.l.c.", "corp", "corp.", "corporation",
  "company", "co", "co.", "plc", "pjsc", "jsc", "ojsc", "cjsc", "gmbh", "ag", "sa", "s.a.", "s.a", "bv", "b.v.",
  "nv", "srl", "s.r.l.", "spa", "s.p.a.", "sarl", "pte", "pty", "kg", "oy", "ab", "as", "a/s", "sdn", "bhd",
  "group", "holding", "holdings", "the", "&", "and", "of", "for", "-",
]);

export function shortName(name: string | null | undefined, max = 22): string {
  if (!name) return "";
  let s = name.replace(/\(.*?\)/g, " ").replace(/[,;]/g, " ").replace(/\s+/g, " ").trim();
  const words = s.split(" ");
  // Drop legal suffixes from the end, and filler words anywhere except the first.
  while (words.length > 1 && SUFFIX.has(words[words.length - 1].toLowerCase())) words.pop();
  const kept = words.filter((w, i) => i === 0 || !SUFFIX.has(w.toLowerCase()));
  s = "";
  let cut = false;
  for (const w of kept) {
    if ((s + " " + w).trim().length > max) {
      cut = true;
      break;
    }
    s = (s + " " + w).trim();
  }
  if (!s) s = kept[0].slice(0, max - 1) + "…";
  // Do not end on a filler word ("IX Peering for").
  const tail = s.split(" ");
  while (tail.length > 1 && SUFFIX.has(tail[tail.length - 1].toLowerCase())) tail.pop();
  s = tail.join(" ");
  // A lone first word hides too much ("Telecommunication"); show the start of the next one.
  if (cut && tail.length === 1 && kept.length > 1 && s.length < max - 4) {
    s = (s + " " + kept[1]).slice(0, max - 1) + "…";
  }
  return s;
}
