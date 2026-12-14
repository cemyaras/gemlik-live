import type { Language } from "./ui-text";

const storageKey = "gemlik-live-language";

export function browserLanguage(locale: string): Language {
  return locale.toLowerCase().split("-")[0] === "tr" ? "tr" : "en";
}

export function initialLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === "tr" || stored === "en") return stored;
  } catch {
    // The browser can block storage in private or restricted contexts.
  }
  return browserLanguage(navigator.language);
}

export function rememberLanguage(language: Language) {
  try {
    window.localStorage.setItem(storageKey, language);
  } catch {
    // The selection still applies to the current page.
  }
}
