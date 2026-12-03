"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  Check,
  Clock3,
  EyeOff,
  Film,
  LockKeyhole,
  ShieldCheck,
  Star,
} from "lucide-react";
import { DEMO_LANGUAGES, DEMO_MOVIES, DEMO_PROVIDERS } from "@/lib/demo";
import type { Movie } from "@/lib/tmdb";
import {
  clearFavorite,
  eligibility,
  remainingMinutes,
  RESPONSE_OPTIONS,
  tally,
  tiedSurvivors,
  type Candidate,
  type Response,
} from "@/lib/veto";
import "@/app/veto.css";
import "@/app/final-choice.css";

import {
  SESSION_KEY,
  confirmDecision,
  freshSession,
  readSession,
  restartSession,
  saveResponse as saveSessionResponse,
  submitTurn,
  startVoting as startSessionVoting,
  pauseSession,
  type Phase,
  type Recovery,
  type Session,
} from "@/lib/session";
import MoviePoster from "@/components/movie-poster";
import RoundSuggestions from "@/components/round-suggestions";
import BackButton from "@/components/back-button";

const serviceName = (id: number) =>
  DEMO_PROVIDERS.find((p) => p.provider_id === id)?.provider_name ||
  "Selected service";
const languageName = (code: string) =>
  DEMO_LANGUAGES.find((l) => l.iso_639_1 === code)?.english_name || code;
const time = (value: number | string) =>
  new Date(value).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
const localDateTime = (value: string) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};

function CandidateInfo({ candidate }: { candidate: Candidate }) {
  return (
    <div className="v-meta">
      <span>{candidate.movie.runtime} min{candidate.runtimeAssumed ? " estimated" : ""}</span>
      <span>Check {serviceName(candidate.source)} for {languageName(candidate.audio)} audio{candidate.subtitles ? " and English subtitles" : ""}</span>
    </div>
  );
}

function FinalChoiceReview({ candidate, session, now, close, confirm }: {
  candidate: Candidate;
  session: Session;
  now: number;
  close: () => void;
  confirm: () => void;
}) {
  const [accessChecked, setAccessChecked] = useState(false);
  const reasons = eligibility(candidate, session.limits, now);
  return (
    <section aria-labelledby="v-final-title" className="v-panel v-final-review">
      <BackButton onClick={close}>Back to results</BackButton>
      <h2 id="v-final-title">Choose {candidate.movie.title} for tonight?</h2>
      <p>
        {candidate.movie.runtime} min{candidate.runtimeAssumed ? " estimated" : ""} · Starting now, the movie would finish at{" "}
        <strong>{time(now + candidate.movie.runtime! * 60_000)}</strong>.
        Your finish deadline is {time(session.limits.deadline)}.
      </p>
      {reasons.length ? <p className="v-alert" role="alert">{reasons.join(" ")} Compare another survivor or review the shared limits.</p> : (
        <label className="v-check">
          <input type="checkbox" data-demo="check-viewing-access" checked={accessChecked}
            onChange={(event) => setAccessChecked(event.target.checked)} />
          <span>We checked playback on {serviceName(candidate.source)} with {languageName(candidate.audio)} audio
            {session.limits.subtitles ? " and English subtitles" : ""}, including any extra cost.
            {candidate.runtimeAssumed && " We checked the actual runtime fits before the deadline."}</span>
        </label>
      )}
      <div className="v-actions">
        <button className="v-primary" data-demo="confirm-final-pick"
          disabled={!accessChecked || reasons.length > 0} onClick={confirm}>
          Confirm our choice <Check size={16} />
        </button>
      </div>
    </section>
  );
}

export default function VetoSession({
  saved,
  onSaveMovie,
  onOpenShortlist,
  onExplore,
  catalogMovies = DEMO_MOVIES,
  catalogNote,
  demo = false,
}: {
  saved: Movie[];
  onSaveMovie: (movie: Movie) => void;
  onOpenShortlist: () => void;
  onExplore: () => void;
  catalogMovies?: Movie[];
  catalogNote?: string;
  demo?: boolean;
}) {
  const [s, setSession] = useState<Session | null>(null);
  const [now, setNow] = useState(0);
  const [storageNote, setStorageNote] = useState("");
  const [notice, setNotice] = useState("");
  const [choice, setChoice] = useState<Response | null>(null);
  const [conflict, setConflict] = useState(false);
  const [proposedPick, setProposedPick] = useState<Candidate | null>(null);
  const [restart, setRestart] = useState<Recovery | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const movieHeadingRef = useRef<HTMLHeadingElement>(null);
  const recoveryHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      let restored: Session | null = null;
      try {
        if (!demo) restored = readSession(sessionStorage.getItem(SESSION_KEY));
      } catch {
        setStorageNote(
          "This browser cannot save the round. Stay in Decide together; switching views or reloading will lose it.",
        );
      }
      setSession(restored || freshSession());
      setNow(Date.now());
    }, 0);
    const clock = setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [demo]);
  useEffect(() => {
    if (!s || demo) return;
    let warning: ReturnType<typeof setTimeout> | undefined;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    } catch {
      warning = setTimeout(
        () =>
          setStorageNote(
            "This round cannot be saved. Stay in Decide together; switching views or reloading will lose it.",
          ),
        0,
      );
    }
    return () => clearTimeout(warning);
  }, [s, demo]);
  const activePhase = s?.phase;
  const activeNomination = s?.nomination;
  const suggestionView = s?.suggestionView;
  const activeVoter = s?.voter;
  const activeMovie = s?.candidates[s.index]?.movie.id;
  const candidateCount = s?.candidates.length;
  useEffect(() => {
    const target = restart
      ? recoveryHeadingRef
      : activePhase === "vote"
        ? movieHeadingRef
        : headingRef;
    target.current?.focus();
  }, [activePhase, activeNomination, suggestionView, activeVoter, activeMovie, candidateCount, restart, proposedPick]);

  if (!s)
    return (
      <div className="v-loading" role="status">
        Preparing your evening…
      </div>
    );
  const update = (patch: Partial<Session>) => {
    setSession({ ...s, ...patch });
    setNotice("");
  };
  const name = (index: number) =>
    s.names[index]?.trim() || `Viewer ${index + 1}`;
  const windowMinutes = remainingMinutes(s.limits.deadline, now);
  const current = s.candidates[s.index];
  const canReturnToShortlist = s.voter === 0 && Object.keys(s.draft).length === 0;
  const savedResponse = current && s.draft[current.movie.id];
  const displayedResponse = choice ?? savedResponse;
  const vetoElsewhere = current && Object.entries(s.draft).some(
    ([id, response]) => Number(id) !== current.movie.id && response === "veto",
  );
  const results = tally(s.candidates, s.ballots);
  const survivors = results.filter(({ eliminated }) => !eliminated);
  const ties = tiedSurvivors(survivors);
  const confirmedPick = survivors.find(({ candidate }) => candidate.movie.id === s.finalChoice?.movieId)?.candidate;
  const favoriteId = clearFavorite(results, s.limits.viewers);
  const savedIds = new Set(saved.map((movie) => movie.id));
  const nominating = s.nomination < s.limits.viewers;
  const stage =
    s.phase === "setup"
      ? 0
      : s.phase === "suggest"
        ? 1
        : ["handoff", "vote", "review", "paused"].includes(s.phase)
          ? 2
          : 3;
  const stageTitle: Record<Phase, string> = {
    setup: "A shared choice.",
    suggest: s.suggestionView === "handoff"
      ? `Pass the device to ${name(s.nomination)}.`
      : nominating
        ? `${name(s.nomination)}, add your suggestion.`
        : s.suggestionView === "edit" ? "Edit group nominations." : "Tonight’s shortlist.",
    handoff:
      s.voter < s.limits.viewers
        ? `Pass the device to ${name(s.voter)}.`
        : "Bring the group back together.",
    vote: `${name(s.voter)}, what do you think?`,
    review: "Review your responses.",
    choose: proposedPick ? "Confirm tonight’s movie." : survivors.length === 0
      ? "No movie survived this round."
      : "Your surviving movies.",
    paused: "The round is paused.",
    stopped: "That’s a wrap for tonight.",
  };
  function pick(value: Response) {
    setNotice("");
    if (value === "veto" && vetoElsewhere) {
      setChoice(null);
      setConflict(true);
      return;
    }
    setChoice(value);
    setConflict(false);
  }
  function saveResponse() {
    if (!current || !displayedResponse || conflict) return;
    const next = saveSessionResponse(s!, displayedResponse);
    if (next === s) return;
    const label = RESPONSE_OPTIONS.find((option) => option.value === displayedResponse)?.label;
    const restored = s!.draft[current.movie.id] === "veto" && choice !== "veto";
    setSession(next);
    setChoice(null);
    setConflict(false);
    setNotice(choice ? `Saved “${label}” for ${current.movie.title}.${restored ? " Your veto is available again." : ""}` : "");
  }
  function goBackInBallot() {
    setChoice(null);
    setConflict(false);
    if (s!.phase === "review") {
      update({ phase: "vote" });
    } else if (s!.phase === "vote" && s!.index > 0) {
      update({ index: s!.index - 1 });
    } else if (canReturnToShortlist) {
      update({ phase: "suggest", index: 0, suggestionView: undefined, resume: "vote" });
    } else {
      update({ phase: "handoff", resume: "vote" });
    }
  }
  function beginFresh() {
    if (!restart) return;
    setSession(restartSession(s!, restart));
    setNotice(restart === "reconsider"
      ? "Fresh round agreed. Previously rejected titles may be suggested again, with fresh responses."
      : "Fresh round started. Only recorded objections stay excluded; other films may be suggested again.");
    setRestart(null);
    setChoice(null);
    setConflict(false);
  }
  function startEvening() {
    setSession(freshSession());
    setChoice(null);
    setNotice("");
    setConflict(false);
    setRestart(null);
  }
  function pause() {
    setSession(pauseSession(s!));
    setNotice("");
    setChoice(null);
    setConflict(false);
  }
  function reviewAccess() {
    pause();
    setRestart("limits");
  }
  function startVoting() {
    const next = startSessionVoting(s!);
    if (next === s) {
      setNotice(
        "The viewing window has changed. Review the shortlist or shared limits.",
      );
      return;
    }
    setSession(next);
    setNotice("");
  }
  return (
    <section className="v-session" aria-label="Veto shared movie decision">
      <ol className="v-stages" aria-label="Decision progress">
        {["Setup", "Suggest", "Vote", "Results"].map((label, i) => (
          <li
            key={label}
            aria-current={i === stage ? "step" : undefined}
            className={i <= stage ? "is-active" : ""}
          >
            <span>{i < stage ? <Check size={14} /> : `0${i + 1}`}</span>
            {label}
          </li>
        ))}
      </ol>
      {s.phase !== "setup" && <header className="v-intro">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>
            {stageTitle[s.phase]}
          </h1>
          {(s.phase === "suggest" || s.phase === "choose") && <p>
            {s.phase === "suggest"
                ? s.suggestionView === "handoff" ? "The next viewer can begin when they have the device."
                  : nominating ? "Suggest one movie for tonight or skip your turn."
                  : s.suggestionView === "edit" ? "Remove a movie or add an idea together. The round can hold up to six."
                  : "Nominations are complete. Review these movies together before everyone votes."
                : (proposedPick ? "Check the finish time and playback details together."
                      : confirmedPick ? "You can still save other surviving movies for later." : survivors.length
                      ? "Discuss the surviving movies, then choose one together. You can also save ideas for later."
                      : "Each movie received at least one veto. Try another set, review the limits, or stop here.")}
          </p>}
        </div>
          {s.phase !== "choose" && <div className="v-time-chip">
            <Clock3 size={17} />
            <span>
              <strong>{windowMinutes} min</strong> remaining
              <br />
              Finish movie by {time(s.limits.deadline)}
            </span>
          </div>}
      </header>}
      {storageNote && (
        <p className="v-alert" role="status">
          {storageNote}
        </p>
      )}
      {notice && s.phase !== "setup" && (
        <p className="v-notice" role="status">
          {notice}
        </p>
      )}

      {restart ? (
        <div
          className="v-panel v-recovery"
          role="region"
          aria-label="Fresh round agreement"
        >
          <p className="v-kicker">AGREE BEFORE STARTING AGAIN</p>
          <h2 ref={recoveryHeadingRef} tabIndex={-1}>
            {restart === "limits"
              ? "Review limits in a fresh round?"
              : restart === "reconsider"
                ? "Reconsider rejected titles in a fresh round?"
                : "Try another set?"}
          </h2>
          <div className="v-recovery-grid">
            <div>
              <strong>Keep</strong>
              <p>
                Viewers, deadline, services, audio, and subtitles.
                {restart === "reconsider"
                  ? " Previously rejected titles may be suggested again by agreement."
                  : " Recorded objections stay excluded. Films without an objection may be suggested again."}
              </p>
            </div>
            <div>
              <strong>Reset</strong>
              <p>
                All candidates and responses{confirmedPick ? " and tonight’s confirmed pick" : ""}. Everyone gets a
                fresh nomination opportunity, a new turn, and one veto.
              </p>
            </div>
            <div>
              <strong>Recheck</strong>
              <p>{windowMinutes} minutes remain until {time(s.limits.deadline)}. Every new movie must fit the time and shared requirements.</p>
            </div>
          </div>
          <p>
            Only continue when the group agrees. Existing ballots will be
            cleared. {restart === "limits"
              ? "Review the shared limits, then nominate each movie again."
              : "Nominate each movie again before starting private turns."}
          </p>
          <div className="v-actions">
            <button className="v-primary" onClick={beginFresh}>
              {restart === "reconsider"
                ? "Agree to reconsider in a fresh round"
                : "Agree to a fresh round"} <ArrowRight size={16} />
            </button>
            <button className="v-secondary" onClick={() => setRestart(null)}>
              Keep this round
            </button>
          </div>
        </div>
      ) : (
        <>
          {s.phase === "setup" && (
            <div className="v-grid v-setup-grid">
              <form
                id="v-setup-form"
                className="v-panel v-setup"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    remainingMinutes(s.limits.deadline) > 0 &&
                    s.limits.services.length &&
                    s.limits.audioLanguages.length
                  )
                    update({ phase: "suggest" });
                  else
                    setNotice(
                      "Choose a future end time, at least one service, and an audio language.",
                    );
                }}
              >
                <div className="v-section-title">
                  <div>
                    <h1 ref={headingRef} tabIndex={-1}>Who’s watching?</h1>
                  </div>
                </div>
                <label className="v-field">
                  Number of viewers
                  <select
                    data-demo="viewer-count"
                    value={s.limits.viewers}
                    onChange={(e) =>
                      update({
                        limits: {
                          ...s.limits,
                          viewers: Number(e.target.value),
                        },
                      })
                    }
                  >
                    {[2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} viewers
                      </option>
                    ))}
                  </select>
                </label>
                <div className="v-name-fields">
                  {s.names.slice(0, s.limits.viewers).map((n, i) => (
                    <label className="v-field" key={i}>
                      Viewer {i + 1}
                      <input
                        data-demo-viewer={i}
                        aria-label={`Viewer ${i + 1} name`}
                        maxLength={30}
                        value={n}
                        onChange={(e) =>
                          update({
                            names: s.names.map((old, j) =>
                              j === i ? e.target.value : old,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="v-divider" />
                <div className="v-section-title">
                  <div>
                    <h2>Viewing limits</h2>
                  </div>
                </div>
                <label className="v-field">
                  Movie must end by
                  <input
                    type="datetime-local"
                    required
                    value={localDateTime(s.limits.deadline)}
                    onChange={(e) => {
                      const date = new Date(e.target.value);
                      if (Number.isFinite(date.getTime()))
                        update({
                          limits: { ...s.limits, deadline: date.toISOString() },
                        });
                    }}
                  />
                </label>
                <p className="v-hint">
                  The credits should finish by this time. If you start now, you have {windowMinutes} minutes.
                </p>
                <fieldset className="v-fieldset">
                  <legend>Streaming services you can use</legend>
                  <div className="v-chips">
                    {DEMO_PROVIDERS.map((p) => (
                      <button
                        key={p.provider_id}
                        type="button"
                        aria-pressed={s.limits.services.includes(p.provider_id)}
                        onClick={() =>
                          update({
                            limits: {
                              ...s.limits,
                              services: s.limits.services.includes(
                                p.provider_id,
                              )
                                ? s.limits.services.filter(
                                    (id) => id !== p.provider_id,
                                  )
                                : [...s.limits.services, p.provider_id],
                            },
                          })
                        }
                      >
                        {s.limits.services.includes(p.provider_id) && (
                          <Check size={13} />
                        )}
                        {p.provider_name}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="v-fieldset">
                  <legend>Audio languages everyone accepts</legend>
                  <div className="v-chips">
                    {DEMO_LANGUAGES.map((l) => (
                      <button
                        data-demo-language={l.iso_639_1}
                        key={l.iso_639_1}
                        type="button"
                        aria-pressed={s.limits.audioLanguages.includes(
                          l.iso_639_1,
                        )}
                        onClick={() =>
                          update({
                            limits: {
                              ...s.limits,
                              audioLanguages: s.limits.audioLanguages.includes(
                                l.iso_639_1,
                              )
                                ? s.limits.audioLanguages.filter(
                                    (code) => code !== l.iso_639_1,
                                  )
                                : [...s.limits.audioLanguages, l.iso_639_1],
                            },
                          })
                        }
                      >
                        {s.limits.audioLanguages.includes(l.iso_639_1) && (
                          <Check size={13} />
                        )}
                        {l.english_name}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label className="v-check">
                  <input
                    type="checkbox"
                    data-demo="subtitles"
                    checked={s.limits.subtitles}
                    onChange={(e) =>
                      update({
                        limits: { ...s.limits, subtitles: e.target.checked },
                      })
                    }
                  />
                  <span>Require English subtitles for every movie</span>
                </label>
              </form>
              <aside className="v-panel v-setup-summary" aria-labelledby="v-setup-summary-title">
                <h2 id="v-setup-summary-title">Tonight’s setup</h2>
                <dl>
                  <dt>{s.limits.viewers} viewers</dt>
                  <dd>{s.names.slice(0, s.limits.viewers).map((_, i) => name(i)).join(", ")}</dd>
                  <dt>Movie must finish by</dt>
                  <dd>{new Date(s.limits.deadline).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · {time(s.limits.deadline)}</dd>
                  <dt>Streaming services</dt>
                  <dd>{s.limits.services.map(serviceName).join(", ") || "Choose a streaming service"}</dd>
                  <dt>Accepted audio</dt>
                  <dd>{s.limits.audioLanguages.map(languageName).join(", ") || "Choose an audio language"}</dd>
                  <dt>English subtitles</dt>
                  <dd>{s.limits.subtitles ? "Required for every movie" : "Optional"}</dd>
                </dl>
                <p className="v-hint">Review these settings together before nominating.</p>
                {notice && <p className="v-alert" role="alert">{notice}</p>}
                <button type="submit" form="v-setup-form" className="v-primary" data-demo="continue">
                  Continue to suggestions <ArrowRight size={17} />
                </button>
              </aside>
            </div>
          )}

          {s.phase === "suggest" && (
            <RoundSuggestions
              key={`${s.nomination}-${s.suggestionView || "suggest"}`}
              session={s} update={update} name={name} now={now} catalogMovies={catalogMovies}
              saved={saved} catalogNote={catalogNote} onExplore={onExplore} startVoting={startVoting}
              onRecover={setRestart}
            />
          )}

          {s.phase === "handoff" && (
            <div className="v-panel v-cover">
              {canReturnToShortlist && <BackButton onClick={goBackInBallot}>Back to shortlist</BackButton>}
              <div className="v-cover-icon">
                <EyeOff size={34} />
              </div>
              <p className="v-kicker">RESPONSES COVERED</p>
              <h2>
                {s.voter > 0 ? `${name(s.voter - 1)} submitted a ballot.` : "Ready for private voting?"}
              </h2>
              <p>
                {s.voter < s.limits.viewers
                  ? `Viewer ${s.voter + 1} of ${s.limits.viewers} · ${name(s.voter)}. Begin when you have the device.`
                  : `All ${s.limits.viewers} ballots are in. Look at the totals together.`}
              </p>
              {s.voter < s.limits.viewers && (
                <p className="v-hint">
                  Each viewer gets one veto per round. A single veto removes a movie even when others want to see it.
                </p>
              )}
              <p className="v-hint v-private-note"><LockKeyhole size={14} />
                Individual answers stay hidden. In a small group, totals may reveal a preference.
              </p>
              <button
                className="v-primary"
                data-demo={s.voter < s.limits.viewers ? "begin-turn" : "show-results"}
                onClick={() => {
                  update({
                    phase: s.voter < s.limits.viewers ? s.resume : "choose",
                  });
                  setChoice(null);
                }}
              >
                {s.voter < s.limits.viewers
                  ? "I’m ready — begin my turn"
                  : "Show group results"}
                <ArrowRight size={17} />
              </button>
            </div>
          )}

          {s.phase === "vote" && current && (
            <div className="v-ballot">
              <BackButton onClick={goBackInBallot}>
                {s.index > 0 ? "Previous movie" : canReturnToShortlist ? "Back to shortlist" : "Back to handoff"}
              </BackButton>
              <div className="v-label-row">
                <span className="v-kicker" id="v-movie-position">
                  VIEWER {s.voter + 1} OF {s.limits.viewers} · MOVIE {s.index + 1} OF {s.candidates.length}
                </span>
                <span className="v-allowance" aria-live="polite">
                  {vetoElsewhere || displayedResponse === "veto" ? 0 : 1} veto remaining
                </span>
              </div>
              <div className="v-panel v-vote-movie">
                <MoviePoster movie={current.movie} className="v-artwork" fallbackClassName="" showFallbackTitle={false} iconSize={30} lazy={false} />
                <div>
                  <p className="v-kicker">
                    {current.movie.release_date?.slice(0, 4)} ·{" "}
                    {current.movie.runtime} MINUTES{current.runtimeAssumed ? " (ESTIMATED)" : ""}
                  </p>
                  <h2 ref={movieHeadingRef} tabIndex={-1} aria-describedby="v-movie-position">
                    {current.movie.title}
                  </h2>
                  <p>{current.movie.overview}</p>
                  <CandidateInfo candidate={current} />
                </div>
              </div>
              <div
                className="v-responses"
                role="group"
                aria-label="Your response"
              >
                {RESPONSE_OPTIONS.map((r) => (
                  <button
                    key={r.value}
                    data-demo-response={r.value}
                    className={`v-response ${r.value === "veto" ? "v-veto" : ""}`}
                    aria-pressed={
                      !conflict &&
                      displayedResponse === r.value
                    }
                    onClick={() => pick(r.value)}
                  >
                    <span className="v-radio">
                      {!conflict && displayedResponse === r.value && (
                        <Check size={14} />
                      )}
                    </span>
                    <strong>{r.label}</strong>
                    <small>{r.description}</small>
                  </button>
                ))}
              </div>
              <p className="v-hint">
                If a movie is inaccessible, use “Access or accessibility issue” to review the group’s limits.
              </p>
              {conflict && (
                <div className="v-alert" role="alert">
                  <strong>Your one active veto is already saved.</strong>
                  <p>
                    Correct an accidental veto in review. If both objections are
                    genuine, pause the round; you do not need to claim
                    willingness.
                  </p>
                  <div className="v-actions">
                    <button
                      className="v-secondary"
                      onClick={() => {
                        update({ phase: "review" });
                        setChoice(null);
                        setConflict(false);
                      }}
                    >
                      Review existing veto
                    </button>
                    <button className="v-secondary" onClick={pause}>
                      Pause this round
                    </button>
                  </div>
                </div>
              )}
              <div className="v-ballot-footer">
                <p className="v-hint">
                  {choice
                    ? "Selected — not saved yet."
                    : s.draft[current.movie.id]
                      ? "Saved. Select a response to change it."
                      : "Choose a response, then save it."}
                </p>
                <button
                  className="v-primary"
                  disabled={!displayedResponse || conflict}
                  onClick={saveResponse}
                  data-demo="save-response"
                >
                  {choice || !savedResponse ? "Save & next" : s.index + 1 === s.candidates.length ? "Review ballot" : "Next movie"} <ArrowRight size={16} />
                </button>
              </div>
              <div className="v-actions">
                <button
                  className="v-text"
                  onClick={() => {
                    update({ phase: "review" });
                    setChoice(null);
                    setConflict(false);
                  }}
                >
                  Review saved responses
                </button>
                <button className="v-text" onClick={pause}>
                  Pause this round
                </button>
                <button className="v-text" onClick={reviewAccess}>
                  Access or accessibility issue
                </button>
              </div>
            </div>
          )}

          {s.phase === "review" && (
            <div className="v-panel v-ballot">
              <BackButton onClick={goBackInBallot}>Back to ballot</BackButton>
              <p className="v-kicker">{name(s.voter)} · Viewer {s.voter + 1} of {s.limits.viewers}</p>
              <p className="v-hint">
                Saved for this turn · {Object.keys(s.draft).length} of{" "}
                {s.candidates.length} answered ·{" "}
                {1 - Object.values(s.draft).filter((v) => v === "veto").length}{" "}
                veto remaining
              </p>
              {s.candidates.map((c, i) => (
                <div className="v-review-row" key={c.movie.id}>
                  <div>
                    <strong>{c.movie.title}</strong>
                    <span>
                      {RESPONSE_OPTIONS.find(
                        (r) => r.value === s.draft[c.movie.id],
                      )?.label || "Not answered"}
                    </span>
                  </div>
                  <button
                    className="v-secondary"
                    onClick={() => {
                      update({ phase: "vote", index: i });
                      setChoice(null);
                    }}
                  >
                    Edit <span className="sr-only">{c.movie.title}</span>
                  </button>
                </div>
              ))}
              <p className="v-hint">Edit any saved answer. Submitting your ballot hides your answers and ends your turn.</p>
              <div className="v-actions">
                <button
                  className="v-primary"
                  disabled={s.candidates.some((c) => !s.draft[c.movie.id])}
                  data-demo="finish-turn"
                  onClick={() => {
                    setSession(submitTurn(s));
                    setNotice("");
                    setChoice(null);
                  }}
                >
                  Submit my ballot <Check size={16} />
                </button>
                <button className="v-text" onClick={pause}>
                  Pause this round
                </button>
                <button className="v-text" onClick={reviewAccess}>
                  Access or accessibility issue
                </button>
              </div>
            </div>
          )}

          {s.phase === "choose" && proposedPick && (
            <FinalChoiceReview candidate={proposedPick} session={s} now={now} close={() => setProposedPick(null)}
              confirm={() => {
                const at = Date.now();
                const next = confirmDecision(s, proposedPick.movie.id, at);
                setNow(at);
                if (next === s) return;
                setSession(next);
                setProposedPick(null);
                setNotice(`The group chose ${proposedPick.movie.title} for tonight.`);
              }}
            />
          )}

          {s.phase === "choose" && !proposedPick && (
            <>
              <div className="v-results-note">
                <ShieldCheck size={20} />
                <p>
                  <strong>{s.ballots.length} completed ballots.</strong> One veto eliminates a movie.
                  {survivors.length > 0 && " Each survivor is an option the group can choose."}
                </p>
              </div>
              {confirmedPick && (
                <section className="v-final-receipt" aria-label="Confirmed group choice" data-demo="confirmed-pick">
                  <Check aria-hidden="true" size={22} />
                  <div><p>Tonight’s confirmed pick</p><h2>{confirmedPick.movie.title}</h2></div>
                </section>
              )}
              {survivors.length > 1 && !favoriteId && !ties.length && (
                <p className="v-tie-note">There’s no single majority favorite. Compare the four totals and discuss which movie fits tonight.</p>
              )}
              {ties.map((titles) => (
                <p className="v-tie-note" key={titles.join("\n")}>
                  <strong>Tied support.</strong> {new Intl.ListFormat("en").format(titles)} received the same totals in all four categories.
                </p>
              ))}
              <div className="v-results">
                {results.map(({ candidate: c, counts, eliminated }) => (
                  <article
                    data-demo-result={c.movie.id}
                    className={`v-panel v-result ${eliminated ? "is-eliminated" : ""} ${c.movie.id === favoriteId ? "is-favorite" : ""}`}
                    key={c.movie.id}
                  >
                    {c.movie.id === favoriteId && <>
                      <span className="v-favorite-sticker" aria-hidden="true">
                        <Star size={44} strokeWidth={6} className="v-favorite-sticker-edge" />
                        <Star size={44} strokeWidth={1.4} className="v-favorite-sticker-star" />
                      </span>
                      <p className="v-favorite-label" title="A majority gave this survivor Really Want, more than any other survivor.">Group favorite</p>
                    </>}
                    <div className="v-result-title">
                      <h2>{c.movie.title}</h2>
                      <span
                        className={`v-status ${eliminated ? "v-status-no" : ""}`}
                      >
                        {eliminated ? "Eliminated" : "Survived — no vetoes"}
                      </span>
                    </div>
                    <CandidateInfo candidate={c} />
                    <div className="v-counts">
                      {RESPONSE_OPTIONS.map((r) => (
                        <div key={r.value}>
                          <strong>{counts[r.value]}</strong>
                          <span>{r.label}</span>
                        </div>
                      ))}
                    </div>
                    {!eliminated && (
                      <div className="v-pick-actions">
                        <button
                          className="v-primary"
                          data-demo-choose={c.movie.id}
                          disabled={confirmedPick?.movie.id === c.movie.id}
                          aria-label={confirmedPick?.movie.id === c.movie.id ? `${c.movie.title} is tonight’s pick` : `Choose ${c.movie.title} for tonight`}
                          onClick={() => { setNow(Date.now()); setProposedPick(c); }}
                        >
                          {confirmedPick?.movie.id === c.movie.id ? <>Tonight’s pick <Check size={16} /></> : "Choose for tonight"}
                        </button>
                        <button
                          className="v-secondary"
                          data-demo-save={c.movie.id}
                          disabled={savedIds.has(c.movie.id)}
                          aria-label={savedIds.has(c.movie.id)
                            ? `${c.movie.title} is in your shortlist`
                            : `Add ${c.movie.title} to shortlist`}
                          onClick={() => {
                            onSaveMovie(c.runtimeAssumed ? { ...c.movie, runtime: undefined } : c.movie);
                            setNotice(`${c.movie.title} added to your shortlist.`);
                          }}
                        >
                          {savedIds.has(c.movie.id)
                            ? <>In shortlist <Check size={15} /></>
                            : <>Add to shortlist <Bookmark size={15} /></>}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              <div className="v-actions">
                <button className="v-secondary" onClick={onOpenShortlist} data-demo="view-shortlist">
                  View shortlist <Bookmark size={16} />
                </button>
                <button
                  className={survivors.length ? "v-secondary" : "v-primary"}
                  onClick={() => setRestart("another")}
                >
                  Try another set
                </button>
                <button className="v-text" onClick={() => setRestart("limits")}>
                  Review shared limits
                </button>
                <button className="v-text" onClick={() => setRestart("reconsider")}>
                  Reconsider rejected titles
                </button>
                <button
                  className="v-text"
                  onClick={() => update({ phase: "stopped" })}
                >
                  {confirmedPick ? "Finish for tonight" : "Stop for tonight"}
                </button>
              </div>
            </>
          )}

          {s.phase === "paused" && (
            <div className="v-panel v-cover">
              <div className="v-cover-icon">
                <EyeOff size={34} />
              </div>
              <h2>Take a moment, together.</h2>
              <p>
                Responses are covered and retained. The movie and reason for
                pausing are not shown. A fresh round clears every ballot only
                after the group agrees.
              </p>
              <div className="v-actions">
                <button
                  className="v-primary"
                  onClick={() => update({ phase: "handoff" })}
                >
                  Resume private turn
                </button>
                <button
                  className="v-secondary"
                  onClick={() => setRestart("another")}
                >
                  Try another set
                </button>
                <button className="v-text" onClick={() => setRestart("limits")}>
                  Review shared limits
                </button>
                <button className="v-text" onClick={() => setRestart("reconsider")}>
                  Reconsider rejected titles
                </button>
                <button
                  className="v-text"
                  onClick={() => update({ phase: "stopped" })}
                >
                  Stop for tonight
                </button>
              </div>
            </div>
          )}
          {s.phase === "stopped" && (
            <div className="v-panel v-cover">
              <div className="v-cover-icon">
                <Film size={32} />
              </div>
              <h2>{confirmedPick ? confirmedPick.movie.title : "Session ended."}</h2>
              <p>{confirmedPick ? "Your group confirmed this movie for tonight." : "You can leave the choice for another evening."}</p>
              <button className="v-primary" onClick={startEvening}>
                Plan another evening <ArrowRight size={17} />
              </button>
            </div>
          )}
        </>
      )}


    </section>
  );
}
