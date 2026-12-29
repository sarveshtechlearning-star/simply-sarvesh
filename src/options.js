// Choices offered by both the web app and the phone app.
export const ENERGY_LEVELS = ["Low", "Okay", "Good"];
export const MENTAL_ACTIVITIES = ["Meditation", "Breathing exercise", "Journaling", "Time outdoors", "Time with people", "Hobby", "Counselling or therapy", "Rest", "Other"];
export const MOODS = ["Very good", "Good", "Okay", "Low", "Very low"];
export const SKIP_REASONS = ["Time shortage", "Office workload", "Fatigue", "Unexpected work", "Other"];
// GS_PAPERS (Answer Writing/Topper Copies' own short-form GS Paper field,
// e.g. "GS1") and GS_PAPER_OPTIONS (Syllabus's long-form field, e.g. "GS
// Paper I") are two different vocabularies for the same thing — comparing
// them directly (s.gsPaper === rec.gsPaper) silently never matches. This
// maps short to long so Answer Writing/Topper Copies can filter Syllabus
// rows (Subject/Micro Topic options) by their own GS Paper correctly.
export const GS_PAPER_SHORT_TO_LONG = {
  GS1: "GS Paper I", GS2: "GS Paper II", GS3: "GS Paper III", GS4: "GS Paper IV", Essay: "Essay",
};
