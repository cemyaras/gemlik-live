import markup from "./data-dialog.html?raw";
import closeIcon from "lucide-static/icons/x.svg?raw";
import { dataset } from "./dataset";
import { element, iconMarkup, translate } from "./ui-dom";
import { DATA_DIALOG_FORMAT, DATA_DIALOG_TEXT } from "./data-dialog-text";
import { UI_TEXT } from "./ui-text";
import type { Language } from "./ui-text";

export function createDataDialog(initialLanguage: Language) {
  const template = document.createElement("template");
  template.innerHTML = markup;
  document.body.append(template.content);
  const dialog = element("#dataDialog", HTMLElement);
  const closeButton = element(".close", HTMLButtonElement, dialog);
  const summary = element("#summary", HTMLElement, dialog);
  const provenance = document.createElement("p");
  const credit = document.createElement("p");
  const estimate = document.createElement("p");
  element("#mappedSource", HTMLElement, dialog).append(provenance);
  element("#measuredSource", HTMLElement, dialog).append(credit);
  element("#estimatedSource", HTMLElement, dialog).append(estimate);
  closeButton.innerHTML = iconMarkup(closeIcon);
  const native = typeof HTMLDialogElement === "function" && dialog instanceof HTMLDialogElement && typeof dialog.showModal === "function" ? dialog : undefined;
  let language = initialLanguage;
  let counts: [number, number, number] | undefined;
  let attribution = "";
  let release = "";
  let estimated = 0;
  let opener: HTMLElement | undefined;
  let inertElements: HTMLElement[] = [];

  function renderMetadata() {
    if (!counts) return;
    const format = DATA_DIALOG_FORMAT[language];
    const integer = new Intl.NumberFormat(language);
    const [buildings, roads, samples] = counts;
    summary.textContent = format.summary(integer.format(buildings), integer.format(roads), integer.format(samples));
    provenance.textContent = `${attribution} ${format.overtureRelease(release)}`;
    estimate.textContent = format.estimatedCount(integer.format(estimated));
  }
  dataset.then(([v, dem]) => {
    counts = [v.buildings.length, v.roads.length, dem.validSamples];
    attribution = v.meta.attribution;
    release = v.meta.overtureRelease;
    estimated = (v.meta.heightSources.estimated ?? 0) + (v.meta.heightSources["estimated from mapped floors"] ?? 0);
    credit.textContent = dem.credit;
    renderMetadata();
  }).catch(() => { /* Static source links remain usable when the dataset fails. */ });

  const fallback = document.createElement("div");
  fallback.className = "dialog-fallback";
  fallback.hidden = true;
  if (!native) {
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    fallback.append(dialog);
    document.body.append(fallback);
  }
  function close() {
    if (native?.open) native.close();
    else if (!fallback.hidden) {
      fallback.hidden = true;
      dialog.removeAttribute("open");
      for (const node of inertElements) node.inert = false;
      inertElements = [];
      opener?.focus();
    }
  }
  closeButton.onclick = close;
  native?.addEventListener("close", () => opener?.focus());
  native?.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
  });
  fallback.addEventListener("click", (event) => {
    if (event.target === fallback) close();
  });
  fallback.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
    if (event.key !== "Tab") return;
    const focusable = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")]
      .filter((node) => node.tabIndex >= 0 && node.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || event.shiftKey && document.activeElement === first ||
        !event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last ?? dialog : first ?? dialog).focus();
    }
  });
  translate(dialog, { ...DATA_DIALOG_TEXT[language], sources: UI_TEXT[language].sources });
  return {
    open(trigger: HTMLElement) {
      if (dialog.hasAttribute("open")) return;
      opener = trigger;
      if (native) native.showModal();
      else {
        inertElements = [...document.body.children].filter((node): node is HTMLElement =>
          node instanceof HTMLElement && node !== fallback && !node.inert);
        for (const node of inertElements) node.inert = true;
        fallback.hidden = false;
        dialog.setAttribute("open", "");
      }
      closeButton.focus();
    },
    close,
    setLanguage(value: Language) {
      language = value;
      translate(dialog, { ...DATA_DIALOG_TEXT[language], sources: UI_TEXT[language].sources });
      renderMetadata();
    },
  };
}
