import { useSyncExternalStore } from "react";

function readLanguage(): string {
  return globalThis.document?.documentElement.lang || (typeof document === "undefined" ? "zh" : navigator.language);
}

function subscribe(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  return () => { observer.disconnect(); };
}

export function storyText(zh: string, en: string): string {
  return readLanguage().toLowerCase().startsWith("zh") ? zh : en;
}

export function useEnglish(): boolean {
  const language = useSyncExternalStore(subscribe, readLanguage, () => "zh");
  return !language.toLowerCase().startsWith("zh");
}
