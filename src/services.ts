import { createGeminiClient } from "./ai/gemini";
import { createTutorAi, type TutorAi } from "./ai/tutorAi";
import { settings } from "./lesson/storage";

/** Builds the AI from the key and model saved on this device. */
export function makeAi(): TutorAi {
  return createTutorAi(
    createGeminiClient({ apiKey: settings.getKey() ?? "", model: settings.getModel() ?? "gemini-3.5-flash-lite" }),
  );
}
