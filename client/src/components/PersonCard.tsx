import { Link } from "react-router-dom";
import { age, isPrivate, lifespan, type PersonView } from "../lib/api";

export function PersonCard({ person, relation }: { person: PersonView; relation?: string }) {
  if (person.visibility === "LOCKED") {
    return (
      <div className="card card-locked">
        {relation && <div className="card-rel">{relation}</div>}
        <div className="name locked">Removed at this person's request</div>
        <div className="meta">Their connections are kept so the web stays intact.</div>
      </div>
    );
  }

  const years = lifespan(person);
  return (
    <Link className={`card${person.visibility === "LIMITED" ? " card-limited" : ""}`} to={`/p/${person.id}`}>
      {person.photoUrl && <img className="card-photo" src={person.photoUrl} alt="" />}
      {relation && <div className="card-rel">{relation}</div>}
      <div className="name">
        {person.displayName}
        {person.claimed && <span className="tag" title="Claimed by the person themselves">claimed</span>}
      </div>
      <div className="meta">
        {person.visibility === "LIMITED"
          ? isPrivate(person)
            ? "Living — details visible to their family only."
            : "Details visible to family only."
          : [age(person) ?? years, person.occupation, person.residence].filter(Boolean).join(" · ") || "No details recorded."}
      </div>
    </Link>
  );
}
