"use client";

import { NO_SPEECH_MESSAGE, NO_VOICE_MESSAGE } from "@/lib/listen/copy";
import { rateLabel, SPEECH_RATES, type SpeechRate } from "@/lib/listen/rates";
import { orderedVoices, preferredVoice, useVoices, voiceForLanguageTags } from "@/lib/listen/voices";
import { saveListenPrefs } from "@/lib/notebook";
import {
  noVoiceForLanguageMessage,
  TUTOR_LANGUAGE_LABELS,
  TUTOR_LANGUAGE_NAMES_EN,
  TUTOR_LANGUAGE_VOICE_TAGS,
  TUTOR_LANGUAGES,
  type TutorLanguage,
} from "@/lib/tutor/languages";

export function ListenSettings({
  rate,
  voiceURI,
  language,
}: {
  rate: SpeechRate;
  voiceURI: string;
  language: TutorLanguage;
}) {
  const voices = useVoices();
  const selected = preferredVoice(voices.voices, voiceURI)?.voiceURI ?? "";
  const languageHasVoice =
    language === "en" ||
    Boolean(voiceForLanguageTags(voices.voices, TUTOR_LANGUAGE_VOICE_TAGS[language], voiceURI));

  return (
    <section className="mt-8">
      <p className="nw-mono text-[12px] text-muted" id="listen-settings">
        Listening
      </p>
      <p className="mt-2 max-w-xl text-base text-ink">
        The language, voice and speed you pick here are used the next time you press Listen. Notes are read on this
        phone.
      </p>
      {!voices.supported ? (
        <p className="mt-3 border-2 border-ink bg-yellow px-3 py-2 text-sm text-ink" role="status">
          {NO_SPEECH_MESSAGE}
        </p>
      ) : null}
      {voices.settled && voices.voices.length === 0 ? (
        <p className="mt-3 border-2 border-ink bg-yellow px-3 py-2 text-sm text-ink" role="status">
          {NO_VOICE_MESSAGE}
        </p>
      ) : null}
      <p className="nw-mono mt-4 text-[12px] text-muted" id="listen-language">
        Reading language
      </p>
      <p className="mt-2 max-w-xl text-base text-ink">
        Listen reads your notes in this language, flowing sentence by sentence.
      </p>
      <div
        className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap"
        role="radiogroup"
        aria-labelledby="listen-language"
      >
        {TUTOR_LANGUAGES.map((code) => {
          const label = TUTOR_LANGUAGE_LABELS[code];
          const english = TUTOR_LANGUAGE_NAMES_EN[code];
          return (
            <button
              key={code}
              type="button"
              role="radio"
              lang={code === "pcm" ? "en-NG" : code}
              aria-checked={language === code}
              aria-label={label === english ? english : `${label} (${english})`}
              title={label === english ? undefined : english}
              className={`nw-btn min-h-11 w-full sm:w-auto ${language === code ? "" : "nw-btn-secondary"}`}
              onClick={() => void saveListenPrefs({ listenLanguage: code })}
            >
              {label}
            </button>
          );
        })}
      </div>
      {voices.settled && voices.voices.length > 0 && !languageHasVoice ? (
        <p className="mt-3 border-2 border-ink bg-yellow px-3 py-2 text-sm text-ink" role="status">
          {noVoiceForLanguageMessage(language)}
        </p>
      ) : null}
      <div className="mt-4 grid grid-cols-4 gap-2" role="radiogroup" aria-labelledby="listen-settings">
        {SPEECH_RATES.map((item) => (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={rate === item}
            className={rate === item ? "listen-speed is-on" : "listen-speed"}
            onClick={() => void saveListenPrefs({ speechRate: item })}
          >
            {rateLabel(item)}
          </button>
        ))}
      </div>
      <label className="mt-4 block max-w-xl">
        <span className="nw-mono text-[12px] text-muted">Voice</span>
        <select
          className="nw-input mt-1"
          value={voices.voices.length === 0 ? "" : selected}
          disabled={!voices.settled || voices.voices.length === 0}
          onChange={(event) => void saveListenPrefs({ voiceURI: event.target.value })}
        >
          {voices.voices.length === 0 ? <option value="">{voices.settled ? "No voice yet" : "Finding a voice..."}</option> : null}
          {orderedVoices(voices.voices).map((voice) => (
            <option key={voice.voiceURI} value={voice.voiceURI}>
              {voice.name} ({voice.lang})
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
