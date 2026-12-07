export type SpeakRequest = {
  text: string;
  rate: number;
  /** speechSynthesis voice to use, or "" to let the device speech engine pick by language. */
  voiceURI: string;
  /** BCP-47 tag set on the utterance when no named voice is used, so the engine can still try that language. */
  lang: string;
};

type Handlers = {
  onIndex: (index: number) => void;
  onDone: () => void;
  onError: (message: string) => void;
};

let token = 0;
let timer = 0;

export function stopSpeaking() {
  token += 1;
  window.clearTimeout(timer);
  window.speechSynthesis?.cancel();
}

/**
 * Android Chrome cuts off one long utterance, and pause() often never resumes,
 * so the note is spoken one sentence at a time — but the sentences are handed
 * to the device speech queue together, so one flows straight into the next
 * with no cancel and no gap between them. Pausing cancels speech and the
 * caller keeps the sentence index; resuming starts the queue again from
 * there. Only a fresh start cancels whatever was speaking before, and
 * cancel() can swallow the next speak(), so that first sentence waits a moment.
 */
export function speakFrom(requests: SpeakRequest[], startIndex: number, handlers: Handlers) {
  const synth = window.speechSynthesis;
  if (!synth) {
    handlers.onError("This browser cannot speak notes yet. Try Chrome on this phone.");
    return;
  }
  const my = ++token;
  window.clearTimeout(timer);
  const begin = () => {
    if (token !== my) return;
    if (startIndex >= requests.length) {
      handlers.onDone();
      return;
    }
    for (let index = startIndex; index < requests.length; index += 1) {
      const request = requests[index];
      if (!request) continue;
      const utterance = new SpeechSynthesisUtterance(request.text);
      utterance.rate = request.rate;
      const voice = request.voiceURI
        ? synth.getVoices().find((item) => item.voiceURI === request.voiceURI)
        : undefined;
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else if (request.lang) {
        utterance.lang = request.lang;
      }
      const at = index;
      utterance.onstart = () => {
        if (token === my) handlers.onIndex(at);
      };
      utterance.onend = () => {
        if (token !== my) return;
        if (at === requests.length - 1) handlers.onDone();
        else handlers.onIndex(at + 1);
      };
      utterance.onerror = (event) => {
        if (token !== my) return;
        if (event.error === "canceled" || event.error === "interrupted") return;
        token += 1;
        handlers.onError("This device could not read that sentence. Try another voice.");
      };
      synth.speak(utterance);
    }
  };
  if (synth.speaking || synth.pending) {
    synth.cancel();
    timer = window.setTimeout(begin, 60);
  } else {
    begin();
  }
}
