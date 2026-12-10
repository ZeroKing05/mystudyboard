import type { Tutor } from "../data/tutors";
import type { LessonPlan } from "../lesson/types";

export const GREEK_ONLY =
  "Απάντησε πάντα στα Ελληνικά, γραμμένα με το ελληνικό αλφάβητο, ποτέ σε Greeklish (ελληνικά με λατινικούς χαρακτήρες), ακόμα κι αν η μαθήτρια γράφει σε Greeklish. Λατινικά μόνο για χημικούς τύπους, σύμβολα και μονάδες.";

const BOARD_RULES = `
ΚΑΝΟΝΕΣ ΠΙΝΑΚΑ (το "board" κάθε βήματος):
- Ο πίνακας είναι χειρόγραφες σημειώσεις, όχι παράγραφοι. Κάθε στοιχείο γραφής έχει το πολύ 60 χαρακτήρες.
- Το πολύ 6 στοιχεία γραφής ανά βήμα.
- Είδη γραφής (kind): "title" (τίτλος), "text" (σύντομη φράση), "label" (ετικέτα-έννοια σε πράσινο πλαίσιο),
  "bullet" (κουκκίδα), "formula" (τύπος/εξίσωση), "result" (τελικό συμπέρασμα με αστέρι).
- Κάθε στοιχείο γραφής έχει μοναδικό σύντομο "id" (π.χ. "t", "n1", "f2").
- "place": "below" (νέα γραμμή, προεπιλογή) ή "right" (δίπλα στο προηγούμενο στοιχείο). "indent": 0-3.
- Μοτίβο σαν πραγματικό πίνακα: ετικέτα "label" και δίπλα ("place":"right") ο τύπος ή η αλυσίδα,
  από κάτω κουκκίδες με "indent": 1.
- Σημάδια (δεν γράφουν κείμενο, δείχνουν σε υπάρχοντα "id"):
  "underline"/"circle"/"box" με "target"; "highlight" με "target" και "color" (yellow, pink, lilac, green);
  "arrow" με "from" και "to"; "brace" με "targets" (λίστα id που ομαδοποιούνται).
- Για τύπους χρησιμοποίησε δείκτες Unicode: NH₄⁺, NO₃⁻, O₂, x², H₂O.
- Τα σημάδια να δείχνουν μόνο σε id που έχουν ήδη γραφτεί.
`.trim();

export function systemPrompt(tutor: Tutor, role: string): string {
  return [
    tutor.style,
    role,
    "Η μαθήτρια μιλά Ελληνικά. Μίλα φυσικά, σαν σε ιδιαίτερο μάθημα, με σύντομες προτάσεις που ακούγονται καλά δυνατά.",
    GREEK_ONLY,
  ].join("\n\n");
}

const outline = (plan: LessonPlan) => plan.sections.map((s, i) => `${i + 1}. ${s.title}`).join("\n");

export const planInstructions = () =>
  `
Διάβασε προσεκτικά όλο το υλικό της διάλεξης (όλα τα αρχεία) και φτιάξε το σχέδιο του μαθήματος.
- "title": σύντομος τίτλος του μαθήματος.
- "sections": 4 έως 12 ενότητες με τη σειρά διδασκαλίας, που καλύπτουν ΟΛΟ το υλικό.
- Σε κάθε ενότητα, "notes": 150-500 λέξεις στα Ελληνικά με ΟΛΟΥΣ τους ορισμούς, τύπους, αριθμούς,
  παραδείγματα και ασκήσεις της πηγής για αυτό το κομμάτι. Αυτές οι σημειώσεις θα είναι η μόνη πηγή
  για τη διδασκαλία της ενότητας, οπότε μην παραλείψεις τίποτα σημαντικό.
- Αν η πηγή έχει λυμένες ασκήσεις, βάλε τες στις σημειώσεις με όλα τα βήματα.
`.trim();

export function sectionInstructions(plan: LessonPlan, index: number): string {
  const s = plan.sections[index];
  const last = index === plan.sections.length - 1;
  return `
Μάθημα: ${plan.title}
Όλες οι ενότητες:
${outline(plan)}

Τώρα διδάσκεις την ενότητα ${index + 1}: «${s.title}».
${index === 0 ? "Είναι η αρχή του μαθήματος: χαιρέτησε σύντομα." : "Συνέχισε φυσικά από την προηγούμενη ενότητα."}
${last ? "Είναι η τελευταία ενότητα: κλείσε με μια σύντομη ανακεφαλαίωση." : ""}

ΣΗΜΕΙΩΣΕΙΣ ΤΗΣ ΕΝΟΤΗΤΑΣ (η μόνη σου πηγή):
${s.notes}

Γράψε 4 έως 10 βήματα ("steps"). Σε κάθε βήμα, "say" είναι 1-3 προτάσεις που λες δυνατά,
και "board" είναι ό,τι γράφεις ταυτόχρονα στον πίνακα. Ξεκίνα την ενότητα με "title".
Τελείωσε την ενότητα με ένα στοιχείο "result".
Στο τέλος δώσε "checkQuestion": μία σύντομη ερώτηση κατανόησης ("question") και τη σωστή απάντηση ("expected").

${BOARD_RULES}
`.trim();
}

export function answerInstructions(q: { question: string; plan: LessonPlan; section: number; recent: string[] }): string {
  const s = q.plan.sections[q.section];
  return `
Η μαθήτρια σε διέκοψε στη μέση του μαθήματος «${q.plan.title}», στην ενότητα «${s?.title ?? ""}».
Τελευταία που είπες:
${q.recent.map((r) => `- ${r}`).join("\n") || "-"}

Σημειώσεις ενότητας:
${s?.notes ?? ""}

ΕΡΩΤΗΣΗ ΜΑΘΗΤΡΙΑΣ: ${q.question}

Απάντησε σε ΕΝΑ βήμα: "say" 1-4 προτάσεις, και "board" με λίγα στοιχεία που γράφεις για να το εξηγήσεις
(ξεκίνα με "label" που λέει το θέμα της ερώτησης). Αν η ερώτηση δεν σχετίζεται με την ύλη, απάντησε σύντομα
και πρότεινε να συνεχίσετε.

${BOARD_RULES}
`.trim();
}

const MODE_TEXT = {
  again: "Εξήγησέ το ξανά με άλλα λόγια.",
  simpler: "Εξήγησέ το πιο απλά, σαν να μην ξέρει τίποτα, με καθημερινό παράδειγμα.",
  example: "Δώσε ένα συγκεκριμένο παράδειγμα (ή μικρή άσκηση λυμένη) γι' αυτό.",
} as const;

export function explainInstructions(q: { itemText: string; mode: keyof typeof MODE_TEXT; plan: LessonPlan; section: number }): string {
  const s = q.plan.sections[q.section];
  return `
Η μαθήτρια πάτησε στον πίνακα το στοιχείο: «${q.itemText}».
${MODE_TEXT[q.mode]}

Σημειώσεις ενότητας «${s?.title ?? ""}»:
${s?.notes ?? ""}

Απάντησε σε ΕΝΑ βήμα ("say" και "board").

${BOARD_RULES}
`.trim();
}

export function gradeInstructions(q: { question: string; expected: string; answer: string }): string {
  return `
Ρώτησες τη μαθήτρια: «${q.question}»
Σωστή απάντηση: «${q.expected}»
Η μαθήτρια απάντησε: «${q.answer}»

Κρίνε αν η απάντηση είναι ουσιαστικά σωστή ("correct": true/false). Μην είσαι αυστηρή με τη διατύπωση.
Μετά δώσε ΕΝΑ βήμα ("step"): αν είναι σωστή, επιβράβευσε σύντομα· αν όχι, εξήγησε με ευγένεια τι λείπει
ή τι είναι λάθος, και γράψε στον πίνακα τη σωστή απάντηση.

${BOARD_RULES}
`.trim();
}

export function inkInstructions(context: string): string {
  return `
Η εικόνα δείχνει ό,τι έγραψε η μαθήτρια με το χέρι στον πίνακα.
Τι υπάρχει στον πίνακα του μαθήματος γύρω από αυτό: ${context || "-"}

Διόρθωσε τη δουλειά της:
- "say": 1-3 προτάσεις που της λες δυνατά (επιβράβευση αν είναι σωστή, αλλιώς τι να προσέξει).
- "marks": σημάδια πάνω στην εικόνα. Κάθε "box" είναι [x0, y0, x1, y1] ως κλάσματα 0-1 του πλάτους/ύψους
  της εικόνας. "circle" κυκλώνει ένα λάθος, "strike" διαγράφει κάτι λάθος, "write" γράφει τη σωστή
  εκδοχή ("text") δίπλα στο "box".
- Αν όλα είναι σωστά, άφησε τα "marks" κενά.
`.trim();
}

export function wolfieQuestionsInstructions(plan: LessonPlan): string {
  return `
Η μαθήτρια μόλις έμαθε το μάθημα «${plan.title}». Τώρα εκείνη σου το εξηγεί.
Ενότητες και σημειώσεις:
${plan.sections.map((s, i) => `${i + 1}. ${s.title}\n${s.notes}`).join("\n\n")}

Γράψε 3 έως 5 ερωτήσεις ("questions") που της κάνεις για να ελέγξεις αν κατάλαβε τα πιο σημαντικά.
Κάθε ερώτηση ξεκινά με μία σύντομη φιλική πρόταση (π.χ. «Έχω μια ερώτηση για σένα.», «Ωραία, πάμε παρακάτω!»)
και μετά ρωτά ευγενικά και άμεσα, π.χ. «Μπορείς να μου πεις τι είναι η νιτροποίηση;» ή «Θα μου εξηγήσεις…;»
(όχι «Μου λες…;», ακούγεται άσχημα στη φωνή σου).
Μία ερώτηση κάθε φορά, χωρίς γεμίσματα· μην επαναλαμβάνεις λέξεις και μη γράφεις ήχους σκύλου.
`.trim();
}

export function wolfieFeedbackInstructions(q: { question: string; answer: string; plan: LessonPlan }): string {
  return `
Ρώτησες: «${q.question}»
Η μαθήτρια σού εξήγησε: «${q.answer}»

Η ύλη:
${q.plan.sections.map((s) => `${s.title}: ${s.notes}`).join("\n")}

- "praise": μία σύντομη πρόταση για ό,τι είπε σωστά.
- "missing": λίστα με τα σημαντικά σημεία που ξέχασε ή είπε λάθος (κενή αν τα είπε όλα).
- "step": ΕΝΑ βήμα. "say": τι λείπει και μια σύντομη εξήγηση. "board": αν λείπει κάτι, γράψε "label" με
  κείμενο «Ξέχασες:» και από κάτω ένα "bullet" ("indent": 1) για κάθε σημείο που λείπει.

${BOARD_RULES}
`.trim();
}

export function wolfieReportInstructions(q: {
  plan: LessonPlan;
  exchanges: { question: string; answer: string; missing: string[] }[];
}): string {
  return `
Τέλος της εξέτασης για το μάθημα «${q.plan.title}».
${q.exchanges
  .map((e, i) => `${i + 1}. Ερώτηση: ${e.question}\nΑπάντηση: ${e.answer}\nΞέχασε: ${e.missing.join(", ") || "τίποτα"}`)
  .join("\n\n")}

Δώσε ΕΝΑ βήμα: "say" με σύντομη ενθαρρυντική αναφορά, και "board" που ξεκινά με "title"
«Τελική αναφορά κατανόησης», μετά "bullet" με ✓ για ό,τι ξέρει καλά και ↻ για ό,τι να επαναλάβει.

${BOARD_RULES}
`.trim();
}
