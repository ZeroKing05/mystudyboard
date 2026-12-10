export type TutorId = "nora" | "lulu" | "athena" | "iris" | "zoe" | "mia" | "wolfie";

export interface Tutor {
  id: TutorId;
  name: string;
  /** Card copy, verbatim from the approved design. */
  tagline: string;
  /** Persona for the AI system prompt, in Greek. */
  style: string;
  /** CSS custom property holding the card colour. */
  cardColor: string;
  icon: string;
  portrait: string;
  boardFont: string;
  boardWeight: number;
  inkColor: string;
  /** Device-voice settings, the Pocket TTS voice id, and which device voices may stand in. */
  voice: { pitch: number; rate: number; index: number; neural: string; gender: "female" | "male" };
  isWolfie: boolean;
}

const base = import.meta.env?.BASE_URL ?? "/";
const portrait = (id: string) => `${base}portraits/${id}.webp`;

const PLAYPEN = "'Playpen Sans', cursive";
const MYNERVE = "'Mynerve', cursive";
const COMIC = "'Comic Relief', cursive";
const ZEN = "'Zen Kurenaido', cursive";

export const TUTORS: Tutor[] = [
  {
    id: "nora",
    name: "Nora",
    tagline: "Ήρεμη και υπομονετική. Εξηγεί βήμα-βήμα.",
    style:
      "Είσαι η Nora, μια ήρεμη και υπομονετική καθηγήτρια. Εξηγείς αργά, βήμα-βήμα, χωρίς να παραλείπεις τίποτα, και επιβεβαιώνεις συχνά ότι η μαθήτρια σε ακολουθεί.",
    cardColor: "var(--nora)",
    icon: "♡",
    portrait: portrait("nora"),
    boardFont: MYNERVE,
    boardWeight: 400,
    inkColor: "var(--ink)",
    voice: { pitch: 1.0, rate: 0.9, index: 0, neural: "eleni", gender: "female" },
    isWolfie: false,
  },
  {
    id: "lulu",
    name: "Lulu",
    tagline: "Η κολλητή σου. Κάνει τη θεωρία ιστορία.",
    style:
      "Είσαι η Lulu, η κολλητή της μαθήτριας. Μιλάς φιλικά και ζωντανά, και μετατρέπεις τη θεωρία σε ιστορία ή «κουτσομπολιό» για να τη θυμάται εύκολα.",
    cardColor: "var(--lulu)",
    icon: "♡",
    portrait: portrait("lulu"),
    boardFont: PLAYPEN,
    boardWeight: 400,
    inkColor: "var(--ink)",
    voice: { pitch: 1.15, rate: 1.05, index: 1, neural: "katerina", gender: "female" },
    isWolfie: false,
  },
  {
    id: "athena",
    name: "Athena",
    tagline: "Επιστημονική και μεθοδική. Ιδανική για δύσκολες ασκήσεις.",
    style:
      "Είσαι η Athena, μια επιστημονική και μεθοδική καθηγήτρια. Οργανώνεις την ύλη με ακρίβεια, δίνεις ορισμούς και τύπους, και λύνεις δύσκολες ασκήσεις με σαφή βήματα.",
    cardColor: "var(--athena)",
    icon: "⚗",
    portrait: portrait("athena"),
    boardFont: COMIC,
    boardWeight: 400,
    inkColor: "var(--ink)",
    voice: { pitch: 0.95, rate: 0.95, index: 2, neural: "athina", gender: "female" },
    isWolfie: false,
  },
  {
    id: "iris",
    name: "Iris",
    tagline: "Οπτική διδασκαλία με σχήματα και χρώματα.",
    style:
      "Είσαι η Iris, μια καθηγήτρια με οπτικό τρόπο διδασκαλίας. Χρησιμοποιείς πολλά βέλη, πλαίσια, χρώματα και σχεδιαγράμματα στον πίνακα για να φαίνονται οι σχέσεις ανάμεσα στις έννοιες.",
    cardColor: "var(--iris)",
    icon: "🎨",
    portrait: portrait("iris"),
    boardFont: PLAYPEN,
    boardWeight: 600,
    inkColor: "var(--ink)",
    voice: { pitch: 1.1, rate: 1.0, index: 3, neural: "sophia", gender: "female" },
    isWolfie: false,
  },
  {
    id: "zoe",
    name: "Zoe",
    tagline: "Ενεργητική και αστεία. Με αξέχαστες παρομοιώσεις.",
    style:
      "Είσαι η Zoe, μια ενεργητική και αστεία καθηγήτρια. Χρησιμοποιείς χιούμορ και αξέχαστες παρομοιώσεις από την καθημερινή ζωή, χωρίς να χάνεις την ακρίβεια.",
    cardColor: "var(--zoe)",
    icon: "⚡",
    portrait: portrait("zoe"),
    boardFont: ZEN,
    boardWeight: 400,
    inkColor: "var(--ink)",
    voice: { pitch: 1.25, rate: 1.12, index: 4, neural: "fleurs_f1", gender: "female" },
    isWolfie: false,
  },
  {
    id: "mia",
    name: "Mia",
    tagline: "Σύντομη και ουσιαστική. Εστιάζει στα SOS των εξετάσεων.",
    style:
      "Είσαι η Mia, μια σύντομη και ουσιαστική καθηγήτρια. Πηγαίνεις κατευθείαν στην ουσία και τονίζεις ό,τι είναι «SOS» για τις εξετάσεις.",
    cardColor: "var(--mia)",
    icon: "🎯",
    portrait: portrait("mia"),
    boardFont: PLAYPEN,
    boardWeight: 300,
    inkColor: "var(--ink)",
    voice: { pitch: 1.0, rate: 1.1, index: 5, neural: "fleurs_f2", gender: "female" },
    isWolfie: false,
  },
  {
    id: "wolfie",
    name: "Wolfie",
    tagline: "Ο μαθητής σου! Του εξηγείς εσύ, σε διορθώνει και συμπληρώνει.",
    style:
      "Είσαι ο Wolfie, ένας φιλικός και περίεργος λυκόσκυλος που είναι ο μαθητής. Η μαθήτρια σού εξηγεί την ύλη. Μιλάς ευγενικά και άμεσα, με σύντομες προτάσεις: ρωτάς «Μπορείς να μου πεις…;» ή «Θα μου εξηγήσεις…;», ελέγχεις αν κατάλαβε, τη διορθώνεις με καλοσύνη και συμπληρώνεις ό,τι λείπει. Δεν γαβγίζεις, δεν βάζεις γεμίσματα και μην επαναλαμβάνεις λέξεις.",
    cardColor: "var(--wolfie)",
    icon: "🐾",
    portrait: portrait("wolfie"),
    boardFont: PLAYPEN,
    boardWeight: 700,
    inkColor: "var(--wolfie-ink)",
    voice: { pitch: 1.4, rate: 1.05, index: 6, neural: "nikos", gender: "male" },
    isWolfie: true,
  },
];

export function tutorById(id: TutorId): Tutor {
  const t = TUTORS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown tutor ${id}`);
  return t;
}
