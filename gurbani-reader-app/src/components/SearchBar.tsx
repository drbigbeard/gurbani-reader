import { useEffect, useState } from "react";
import {
  activeVoiceRoute,
  listenForSearch,
  stopVoiceSearch,
  voiceSearchAvailable,
} from "../lib/voice-search";
import { GurmukhiKeyboard } from "./GurmukhiKeyboard";
import { Icon } from "./Icon";

export function SearchBar({
  value,
  onChange,
  onSubmit,
  onVoice,
  notify,
  fail,
  showVoiceLanguage = false,
  onListen,
  listeningToAudio = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => Promise<void>;
  onVoice: (alternatives: string[]) => Promise<void>;
  notify: (message: string) => void;
  fail: (message: string) => void;
  showVoiceLanguage?: boolean;
  /** Starts or stops listening to Gurbani or Keertan playing nearby. */
  onListen?: () => void;
  listeningToAudio?: boolean;
}) {
  const [keyboard, setKeyboard] = useState(false);
  const [language, setLanguage] = useState<"pa-IN" | "en-GB">("pa-IN");
  const [listening, setListening] = useState(false);
  const [alternatives, setAlternatives] = useState<string[]>([]);

  useEffect(
    () => () => {
      void stopVoiceSearch();
    },
    [],
  );

  async function startVoice() {
    if (listening) {
      await stopVoiceSearch();
      return;
    }
    setListening(true);
    setAlternatives([]);
    try {
      if (!(await voiceSearchAvailable()))
        throw new Error("Voice search is not available on this device.");
      const heard = await listenForSearch(language);
      if (!heard.length) throw new Error("No speech was recognised.");
      setAlternatives(heard);
      await onVoice(heard);
      notify(
        `Searched ${heard.length} recognised voice ${heard.length === 1 ? "transcript" : "alternatives"} · ${activeVoiceRoute()}.`,
      );
    } catch (error) {
      fail(
        error instanceof Error
          ? error.message
          : "Voice search could not start.",
      );
    } finally {
      setListening(false);
    }
  }

  return (
    <>
      <form
        className="search-row large shared-search"
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit();
        }}
      >
        <input
          aria-label="Search Gurbani"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Gurmukhi, Roman, English or first letters"
        />
        {value && (
          <button
            type="button"
            className="search-icon-button"
            aria-label="Clear search"
            onClick={() => onChange("")}
          >
            <Icon name="close" />
          </button>
        )}
        <button
          type="button"
          aria-label="Open Gurmukhi keyboard"
          title="Gurmukhi keyboard"
          className="keyboard-button"
          onClick={() => setKeyboard((current) => !current)}
        >
          ਕ
        </button>
        <button
          type="button"
          className="voice-button"
          aria-label={listening ? "Stop voice search" : "Voice search"}
          onClick={() => void startVoice()}
        >
          <Icon name={listening ? "stop_circle" : "mic"} />
        </button>
        {onListen && (
          <button
            type="button"
            className={`listen-icon-button ${listeningToAudio ? "active" : ""}`}
            aria-label={listeningToAudio ? "Stop listening" : "Listen to Gurbani or Keertan"}
            title="Listen to Gurbani or Keertan"
            onClick={onListen}
          >
            <Icon name={listeningToAudio ? "stop_circle" : "hearing"} />
          </button>
        )}
        <button aria-label="Run search">
          <Icon name="search" />
        </button>
      </form>
      {showVoiceLanguage && (listening || language !== "pa-IN" || alternatives.length > 0) && (
        <div className="voice-options">
          <span>Voice:</span>
          <button
            className={language === "pa-IN" ? "active" : ""}
            onClick={() => setLanguage("pa-IN")}
          >
            Punjabi
          </button>
          <button
            className={language === "en-GB" ? "active" : ""}
            onClick={() => setLanguage("en-GB")}
          >
            Roman / English
          </button>
          {listening && <small>Listening…</small>}
        </div>
      )}
      {alternatives.length > 0 && (
        <div className="voice-alternatives">
          <small>Heard — every alternative was searched:</small>
          {alternatives.map((option) => (
            <button
              key={option}
              onClick={() =>
                void onVoice([
                  option,
                  ...alternatives.filter((candidate) => candidate !== option),
                ])
              }
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {keyboard && (
        <GurmukhiKeyboard
          value={value}
          onChange={onChange}
          close={() => setKeyboard(false)}
        />
      )}
    </>
  );
}
