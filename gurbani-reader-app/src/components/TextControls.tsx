import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { ReaderPreferences } from "../lib/persistence";
import { Icon } from "./Icon";

type SetPreferences = (
  next: ReaderPreferences | ((current: ReaderPreferences) => ReaderPreferences),
) => void;
type Panel = "appearance" | "layers" | null;
const themes: ReaderPreferences["theme"][] = [
  "paper",
  "sepia",
  "light",
  "dark",
  "black",
];
const themeBackground: Record<ReaderPreferences["theme"], string> = {
  paper: "#fbf7ed",
  sepia: "#f3e6cc",
  light: "#ffffff",
  dark: "#17201d",
  black: "#000000",
};

/**
 * The one slim bar at the top of every reading screen: back, what is being read, any
 * paging buttons, then text size (Aa) and Layers. Read / Study lives inside Layers.
 */
export function TextControls({
  preferences,
  setPreferences,
  onBack,
  title,
  children,
}: {
  preferences: ReaderPreferences;
  setPreferences: SetPreferences;
  onBack?: () => void;
  title?: ReactNode;
  children?: ReactNode;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const adjust = (
    key: "textScale" | "transliterationScale" | "interpretationScale",
    delta: number,
  ) =>
    setPreferences((current) => ({
      ...current,
      [key]: clamp(current[key] + delta, 0.55, 2),
    }));
  useEffect(() => {
    const close = () => setPanel(null);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("gurbani:close-overlay", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("gurbani:close-overlay", close);
      window.removeEventListener("keydown", key);
    };
  }, []);
  const toggle = (next: Exclude<Panel, null>) =>
    setPanel((current) => (current === next ? null : next));
  return (
    <div className="reader-bar">
      {onBack && (
        <button className="bar-icon" aria-label="Back" onClick={onBack}>
          <Icon name="arrow_back" />
        </button>
      )}
      <div className="reader-bar-title">{title}</div>
      {children}
      <button
        className={panel === "appearance" ? "bar-icon active" : "bar-icon"}
        aria-expanded={panel === "appearance"}
        aria-label="Text size and appearance"
        onClick={() => toggle("appearance")}
      >
        Aa
      </button>
      <button
        className={panel === "layers" ? "bar-icon active" : "bar-icon"}
        aria-expanded={panel === "layers"}
        aria-label="Layers: transliteration, translation and study tools"
        onClick={() => toggle("layers")}
      >
        <Icon name="layers" />
      </button>
      {panel && (
        <div className="control-backdrop" onClick={() => setPanel(null)}>
          <section
            className={`control-grid control-popover ${panel === "layers" ? "layers-popover" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={
              panel === "appearance" ? "Appearance" : "Reading layers"
            }
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <b>{panel === "appearance" ? "Appearance" : "Reading layers"}</b>
              <button className="popover-close" onClick={() => setPanel(null)}>
                Close
              </button>
            </header>
            {panel === "appearance" ? (
              <>
                {preferences.readerMode === "study" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={preferences.wordMode}
                      onChange={(event) =>
                        setPreferences((current) => ({
                          ...current,
                          wordMode: event.target.checked,
                        }))
                      }
                    />{" "}
                    Tap individual Gurmukhi words
                  </label>
                )}
                <Control
                  label="Gurmukhi"
                  value={preferences.textScale}
                  decrease={() => adjust("textScale", -0.1)}
                  increase={() => adjust("textScale", 0.1)}
                />
                <label>
                  Gurmukhi weight
                  <select
                    value={preferences.gurmukhiWeight}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        gurmukhiWeight: event.target
                          .value as ReaderPreferences["gurmukhiWeight"],
                      }))
                    }
                  >
                    <option value="normal">Normal</option>
                    <option value="bold">Bold</option>
                  </select>
                </label>
                <Control
                  label="Latin / English"
                  value={preferences.transliterationScale}
                  decrease={() => adjust("transliterationScale", -0.1)}
                  increase={() => adjust("transliterationScale", 0.1)}
                />
                <Control
                  label="Interpretation"
                  value={preferences.interpretationScale}
                  decrease={() => adjust("interpretationScale", -0.1)}
                  increase={() => adjust("interpretationScale", 0.1)}
                />
                <label className="spacing-control">
                  <span>Line spacing</span>
                  <input
                    type="range"
                    min="1.15"
                    max="2.4"
                    step="0.05"
                    value={preferences.lineSpacing}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        lineSpacing: Number(event.target.value),
                      }))
                    }
                  />
                  <b>{preferences.lineSpacing.toFixed(2)}</b>
                </label>
                <fieldset className="theme-choices">
                  <legend>Theme</legend>
                  {themes.map((theme) => (
                    <button
                      className={preferences.theme === theme ? "active" : ""}
                      key={theme}
                      onClick={() =>
                        setPreferences((current) => ({
                          ...current,
                          theme,
                          backgroundColor: themeBackground[theme],
                        }))
                      }
                    >
                      {theme}
                    </button>
                  ))}
                </fieldset>
                <label>
                  Background colour{" "}
                  <input
                    type="color"
                    value={preferences.backgroundColor}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        backgroundColor: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Gurmukhi colour{" "}
                  <input
                    type="color"
                    value={preferences.gurmukhiColor}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        gurmukhiColor: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Latin / English colour{" "}
                  <input
                    type="color"
                    value={preferences.latinColor}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        latinColor: event.target.value,
                      }))
                    }
                  />
                </label>
              </>
            ) : (
              <>
                <div className="reader-mode-toggle" aria-label="Reading view">
                  <button
                    className={preferences.readerMode === "reading" ? "active" : ""}
                    onClick={() =>
                      setPreferences((current) => ({ ...current, readerMode: "reading" }))
                    }
                  >
                    <Icon name="menu_book" /> Read
                  </button>
                  <button
                    className={preferences.readerMode === "study" ? "active" : ""}
                    onClick={() =>
                      setPreferences((current) => ({ ...current, readerMode: "study" }))
                    }
                  >
                    <Icon name="edit_note" /> Study
                  </button>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={preferences.showTransliteration}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        showTransliteration: event.target.checked,
                      }))
                    }
                  />{" "}
                  Transliteration
                </label>
                <label>
                  Transliteration style
                  <select
                    value={preferences.transliterationStyle}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        transliterationStyle: event.target
                          .value as ReaderPreferences["transliterationStyle"],
                      }))
                    }
                  >
                    <option value="banidb">BaniDB</option>
                    <option value="tggsp">TGGSP (whole Shabads only)</option>
                  </select>
                </label>
                <label>
                  Translation
                  <select
                    value={preferences.translationSource}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        translationSource: event.target
                          .value as ReaderPreferences["translationSource"],
                      }))
                    }
                  >
                    <option value="off">Off</option>
                    <option value="banidb">BaniDB</option>
                    <option value="tggsp">TGGSP where available</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={preferences.showWordAnalysis}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        showWordAnalysis: event.target.checked,
                      }))
                    }
                  />{" "}
                  TGGSP etymology
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={preferences.showProviderLayers}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        showProviderLayers: event.target.checked,
                      }))
                    }
                  />{" "}
                  Commentary and transcreation
                </label>
                <label>
                  TGGSP language
                  <select
                    value={preferences.tggspLanguage}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        tggspLanguage: event.target
                          .value as ReaderPreferences["tggspLanguage"],
                      }))
                    }
                  >
                    <option value="english">English</option>
                    <option value="panjabi">Panjabi</option>
                    <option value="both">Both</option>
                  </select>
                </label>
                <p className="rail-key">
                  <span className="rail-sample tggsp" /> TGGSP
                  <span className="rail-sample banidb" /> BaniDB
                  <small>The coloured line beside a translation shows where it comes from.</small>
                </p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Control({
  label,
  value,
  decrease,
  increase,
}: {
  label: string;
  value: number;
  decrease: () => void;
  increase: () => void;
}) {
  return (
    <div className="scale-control">
      <span>{label}</span>
      <div>
        <button onClick={decrease} aria-label={`Reduce ${label} size`}>
          −
        </button>
        <b>{Math.round(value * 100)}%</b>
        <button onClick={increase} aria-label={`Increase ${label} size`}>
          +
        </button>
      </div>
    </div>
  );
}
function clamp(value: number, min: number, max: number) {
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}
