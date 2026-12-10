import { describe, it, expect } from "vitest";
import { TUTORS, tutorById } from "../../src/data/tutors";

describe("tutors", () => {
  it("has 6 teachers then Wolfie, who is the only isWolfie", () => {
    expect(TUTORS.length).toBe(7);
    expect(TUTORS.map((t) => t.id)).toEqual(["nora", "lulu", "athena", "iris", "zoe", "mia", "wolfie"]);
    expect(TUTORS.filter((t) => t.isWolfie).map((t) => t.id)).toEqual(["wolfie"]);
  });

  it("gives every tutor a unique voice index", () => {
    const idx = TUTORS.map((t) => t.voice.index);
    expect(new Set(idx).size).toBe(7);
  });

  it("uses the card copy from the approved design", () => {
    expect(tutorById("athena").tagline).toBe("Επιστημονική και μεθοδική. Ιδανική για δύσκολες ασκήσεις.");
    expect(tutorById("nora").tagline).toBe("Ήρεμη και υπομονετική. Εξηγεί βήμα-βήμα.");
  });
});
