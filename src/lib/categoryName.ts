/** An expense category's name in the app's language, or the other one when it has no translation. */
export function categoryName(category: { name_fr: string; name_en: string }, lang: "EN" | "FR"): string {
  return lang === "FR" ? category.name_fr || category.name_en : category.name_en || category.name_fr;
}
