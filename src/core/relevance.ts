import { plainText } from "./html-door.ts";

const NEURO_KEYWORDS = /\b(neuro\w*|brain\w*|bci|eeg|ecog|emg|fnirs|meg|cortex|cortical|intracortical|electrophysiolog\w*|neural|neuromodulation|neurostimulation|spinal cord|electrode\w*|cognitive|cognition)\b/i;

export function mentionsNeuro(title: string, descriptionHtml: string | null): boolean {
  return NEURO_KEYWORDS.test(title) || (descriptionHtml !== null && NEURO_KEYWORDS.test(plainText(descriptionHtml.replace(/<[^>]*>/g, " "))));
}
