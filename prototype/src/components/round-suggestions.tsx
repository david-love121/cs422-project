"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Film } from "lucide-react";
import MoviePoster from "./movie-poster";
import BackButton from "./back-button";
import { DEMO_GENRES, DEMO_LANGUAGES, DEMO_PROVIDERS } from "@/lib/demo";
import type { Recovery, Session } from "@/lib/session";
import type { Movie } from "@/lib/tmdb";
import { assumeCandidate, eligibility, PROTOTYPE_RUNTIME_MINUTES, type Candidate } from "@/lib/veto";
import "@/app/round-suggestions.css";

function movieFacts(movie: Movie, runtimeAssumed = !movie.runtime) {
  const genres = DEMO_GENRES.filter((genre) => movie.genre_ids.includes(genre.id));
  const language = DEMO_LANGUAGES.find((item) => item.iso_639_1 === movie.original_language);
  return [
    movie.release_date?.slice(0, 4),
    `${movie.runtime || PROTOTYPE_RUNTIME_MINUTES} min${runtimeAssumed ? " assumed" : ""}`,
    genres.map((genre) => genre.name).join(", ") || "Genre unavailable",
    language || movie.original_language ? `${language?.english_name || movie.original_language} original audio` : "Language unavailable",
  ].filter(Boolean).join(" · ");
}

function RoundDetails({ candidate }: { candidate: Candidate }) {
  const { movie, audio, source } = candidate;
  const service = DEMO_PROVIDERS.find((provider) => provider.provider_id === source)?.provider_name || "Selected service";
  const language = DEMO_LANGUAGES.find((item) => item.iso_639_1 === audio)?.english_name || audio;
  const listings = DEMO_PROVIDERS.filter((provider) => movie.provider_ids?.includes(provider.provider_id));
  return <>
    <p className="v-film-facts">{movieFacts(movie, candidate.runtimeAssumed)}</p>
    {movie.overview && <p className="v-film-synopsis">{movie.overview}</p>}
    <p className="v-film-facts">Check {service} for {language} audio{candidate.subtitles && " and English subtitles"}.</p>
    <details className="v-film-facts">
      <summary>Streaming listings</summary>
      <p>{listings.length ? `Listed in the catalog on ${listings.map((item) => item.provider_name).join(", ")}.`
        : "This catalog has no named streaming listing for the movie."}</p>
    </details>
  </>;
}

type Props = {
  session: Session;
  update: (patch: Partial<Session>) => void;
  name: (viewer: number) => string;
  now: number;
  saved: Movie[];
  catalogMovies: Movie[];
  catalogNote?: string;
  onExplore: () => void;
  startVoting: () => void;
  onRecover: (mode: Recovery) => void;
};

export default function RoundSuggestions({
  session, update, name, now, saved, catalogMovies, catalogNote, onExplore, startVoting, onRecover,
}: Props) {
  const { nomination, candidates, excluded, limits, suggestionView } = session;
  const viewers = limits.viewers;
  const nominating = nomination < viewers;
  const groupEdit = suggestionView === "edit";
  const added = nominating ? candidates.find((candidate) => candidate.nominatedBy === nomination) : undefined;
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Movie | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  const [groupNotice, setGroupNotice] = useState("");
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const finishButton = useRef<HTMLButtonElement>(null);
  const catalog = [...new Map([...catalogMovies, ...saved].map((movie) => [movie.id, movie])).values()];
  const matches = catalog.filter((movie) => movie.title.toLowerCase().includes(search.trim().toLowerCase()));
  const available = matches.filter((movie) =>
    !excluded.includes(movie.id) && !candidates.some((candidate) => candidate.movie.id === movie.id));
  const preview = selected && assumeCandidate(selected, limits, nominating ? nomination : null);
  const problems = candidates.flatMap((candidate) => eligibility(candidate, limits, now));
  const noEligible = !candidates.length && !available.some((movie) =>
    !eligibility(assumeCandidate(movie, limits, null), limits, now).length);

  useEffect(() => {
    if (selected) previewHeading.current?.focus();
  }, [selected]);

  function inspect(movie: Movie) {
    setError("");
    setGroupNotice("");
    const reasons = eligibility(assumeCandidate(movie, limits, nominating ? nomination : null), limits);
    if (reasons.length) {
      setError(`${movie.title}: ${reasons.join(" ")}`);
      return;
    }
    setSelected(movie);
  }

  function record() {
    if (!preview || excluded.includes(preview.movie.id) ||
      candidates.some((candidate) => candidate.movie.id === preview.movie.id) ||
      (candidates.length >= 6 && !added)) return;
    const reasons = eligibility(preview, limits);
    if (reasons.length) {
      setError(`${preview.movie.title}: ${reasons.join(" ")}`);
      return;
    }
    update({ candidates: added
      ? candidates.map((candidate) => candidate === added ? preview : candidate)
      : [...candidates, preview] });
    setGroupNotice(groupEdit ? `${preview.movie.title} added as a group suggestion.` : "");
    setSelected(null);
    setReplacing(false);
    setSearch("");
    setError("");
  }

  function finish() {
    const next = nomination + 1;
    update({ nomination: next, suggestionView: next < viewers ? "handoff" : undefined });
  }

  function remove(candidate: Candidate) {
    update({ candidates: candidates.filter((item) => item.movie.id !== candidate.movie.id) });
    setGroupNotice(`${candidate.movie.title} removed from the round.`);
    setReplacing(false);
    setSelected(null);
    setSearch("");
    setError("");
  }

  const recoveryActions = <div className="v-actions">
    <button className="v-text" onClick={() => onRecover("limits")}>Review shared limits</button>
    {!!excluded.length && <button className="v-text" onClick={() => onRecover("reconsider")}>Reconsider rejected titles</button>}
    <button className="v-text" onClick={() => update({ phase: "stopped" })}>Stop for tonight</button>
  </div>;

  if (suggestionView === "handoff") {
    return <div className="v-panel v-cover">
      {nomination > 0 && <BackButton onClick={() => update({ nomination: nomination - 1, suggestionView: undefined })}>
        Back to {name(nomination - 1)}’s suggestion
      </BackButton>}
      <p className="v-kicker">Viewer {nomination + 1} of {viewers}</p>
      <h2>Ready, {name(nomination)}?</h2>
      <p>{nomination} of {viewers} suggestion turns complete.</p>
      <button className="v-primary" data-demo="begin-nomination" onClick={() => update({ suggestionView: undefined })}>
        Begin my suggestion
      </button>
    </div>;
  }

  function shortlistCard(candidate: Candidate) {
    return <article className="v-shortlist-item v-round-card" key={candidate.movie.id}>
      <h3>{candidate.movie.title}</h3>
      <span className="v-round-origin">{candidate.nominatedBy === null ? "Added by the group" : `Nominated by ${name(candidate.nominatedBy)}`}</span>
      <RoundDetails candidate={candidate} />
      {eligibility(candidate, limits, now).map((reason) => <p className="v-error" key={reason}>{reason}</p>)}
      {groupEdit && <button className="v-text" onClick={() => remove(candidate)} aria-label={`Remove ${candidate.movie.title} from round`}>Remove</button>}
    </article>;
  }

  if (!nominating && !groupEdit) {
    return <section className="v-panel" aria-label="Shortlist review">
      <BackButton onClick={() => update({ suggestionView: "edit" })}>Back to nominations</BackButton>
      <h2>{candidates.length === 0 ? "No movies on tonight’s shortlist." :
        `${candidates.length} ${candidates.length === 1 ? "movie is" : "movies are"} ready to review.`}</h2>
      {candidates.length > 0 ? <>
        <div className="v-round-cards">{candidates.map(shortlistCard)}</div>
        <p className="v-hint">Check the streaming and audio plan in your service. Each viewer will rate this same set privately.</p>
      </> : <p className="v-hint">{!catalog.length
        ? (catalogNote || "There are no movies in this collection yet.")
        : noEligible ? "No available title fits the current limits. Review your limits or explore more movies."
        : "Go back to nominations to add a movie before voting."}</p>}
      <div className="v-actions">
        <button className="v-primary" disabled={!candidates.length || !!problems.length}
          onClick={startVoting} data-demo="start-voting">Start private voting</button>
      </div>
      {recoveryActions}
    </section>;
  }

  function openReplacementSearch() {
    setReplacing(true);
    setGroupNotice("");
    requestAnimationFrame(() => searchBox.current?.focus());
  }

  let backButton;
  if (preview) {
    backButton = <BackButton onClick={() => {
      setSelected(null);
      setError("");
      requestAnimationFrame(() => searchBox.current?.focus());
    }}>Back to search</BackButton>;
  } else if (replacing) {
    backButton = <BackButton onClick={() => {
      setReplacing(false);
      setError("");
      requestAnimationFrame(() => finishButton.current?.focus());
    }}>Back to my added suggestion</BackButton>;
  } else if (groupEdit) {
    backButton = <BackButton onClick={() => update({ suggestionView: undefined })}>Back to shortlist</BackButton>;
  } else if (nomination > 0) {
    backButton = <BackButton onClick={() => update({ suggestionView: "handoff" })}>Back to {name(nomination)}’s handoff</BackButton>;
  } else if (added) {
    backButton = <BackButton onClick={openReplacementSearch}>Back to search</BackButton>;
  } else if (!candidates.length) {
    backButton = <BackButton onClick={() => update({ phase: "setup", suggestionView: undefined })}>Back to setup</BackButton>;
  }

  const canSearch = !added || replacing;
  return <div className="v-grid v-nominations">
    <section className="v-panel" aria-label={groupEdit ? "Group suggestions" : "Current suggestion"}>
      {backButton}
      <h2>{groupEdit ? "Add a group suggestion" : `Viewer ${nomination + 1} of ${viewers}`}</h2>
      {groupNotice && <p className="v-hint" role="status">{groupNotice}</p>}
      {added && <div className="v-shortlist-item v-round-added" role="status">
        <span className="v-round-origin"><Check size={15} /> Added to tonight’s shortlist</span>
        <h3>{added.movie.title}</h3>
        <RoundDetails candidate={added} />
      </div>}
      {added && !replacing && <div className="v-actions">
        <button ref={finishButton} className="v-primary" data-demo="finish-nomination" onClick={finish}>Finish {name(nomination)}’s turn</button>
        <button className="v-secondary" onClick={openReplacementSearch}>Change my suggestion</button>
        <button className="v-text" onClick={() => remove(added)}>Remove my suggestion</button>
      </div>}

      {canSearch && (candidates.length < 6 || !!added) && <>
        {!preview ? <>
          <label className="v-field">Find a movie
            <input type="search" ref={searchBox} data-demo="search" placeholder="Search the collection or your saved ideas"
              value={search} onChange={(event) => { setSearch(event.target.value); setError(""); }} />
          </label>
          {error && <p className="v-error" role="alert">{error}</p>}
          <div className="v-catalog">
            {available.map((movie) => (
              <button key={movie.id} data-demo-movie={movie.id} className="v-catalog-row" onClick={() => inspect(movie)}>
                <span aria-hidden="true"><MoviePoster movie={movie} className="v-mini-poster" fallbackClassName="" showFallbackTitle={false} iconSize={17} /></span>
                <span>
                  <strong>{movie.title}</strong><small>{movieFacts(movie)}{saved.some((item) => item.id === movie.id) && " · Saved idea"}</small>
                  {movie.overview && <span className="v-result-synopsis">{movie.overview}</span>}
                </span>
              </button>
            ))}
          </div>
          {!available.length && <p className="v-hint">{!matches.length
            ? "No match in the titles currently shown or your saved ideas."
            : excluded.some((id) => matches.some((movie) => movie.id === id))
              ? "An earlier objection excludes the matching movie or movies from this round."
              : "The matching movie or movies are already on tonight’s shortlist."}</p>}
          {catalogNote && <p className="v-hint">{catalogNote}</p>}
          {!groupEdit && !matches.length && <button className="v-text" onClick={onExplore}>Explore more movies</button>}
        </> : <div className="v-round-preview">
          <span className="v-kicker">Selected for review</span>
          <h3 ref={previewHeading} tabIndex={-1}>{preview.movie.title}</h3>
          <RoundDetails candidate={preview} />
          {error && <p className="v-error" role="alert">{error}</p>}
          <div className="v-actions">
            <button className="v-primary" data-demo="confirm-nomination" onClick={record}>
              {groupEdit ? "Add group suggestion" : added ? "Replace my suggestion" : "Add my suggestion"}
            </button>
          </div>
        </div>}
      </>}
      {nominating && !added && <button className="v-text" onClick={finish}>Skip my suggestion</button>}
      {groupEdit && candidates.length === 6 && <p className="v-hint">All six places are filled. Remove a movie to add another.</p>}
      {groupEdit && !preview && <div className="v-actions">
        <button className="v-primary" onClick={() => update({ suggestionView: undefined })}>Done editing</button>
        <button className="v-text" onClick={onExplore}>Explore more movies</button>
      </div>}
      {recoveryActions}
    </section>
    <aside className="v-panel v-nomination-progress">
      <h2>{groupEdit ? `Tonight’s shortlist · ${candidates.length} / 6` : "Nomination progress"}</h2>
      {groupEdit ? candidates.map(shortlistCard) : <ol>
        {session.names.slice(0, viewers).map((_, index) => {
          const movie = candidates.find((candidate) => candidate.nominatedBy === index)?.movie;
          return <li key={index} aria-current={nomination === index ? "step" : undefined}>
            <strong>{name(index)}</strong>
            <span>{movie ? `${movie.title} · Added` : index < nomination ? "Skipped" : index === nomination ? "Current turn" : "Waiting for turn"}</span>
          </li>;
        })}
      </ol>}
      {groupEdit && !candidates.length && <p className="v-hint"><Film size={16} /> Your shortlist is empty.</p>}
    </aside>
  </div>;
}
