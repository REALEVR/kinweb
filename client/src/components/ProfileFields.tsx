import { useState, type ChangeEvent } from "react";
import { shrinkPhoto } from "../lib/photo";

export interface ProfileExtras { photoUrl: string | null; occupation: string; residence: string }

/** Photo, occupation and place, shared by every form that describes a person. */
export function ProfileFields({ value, onChange, lived = false }: {
  value: ProfileExtras; onChange: (v: ProfileExtras) => void; lived?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try { onChange({ ...value, photoUrl: await shrinkPhoto(file) }); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <>
      <div className="photo-field">
        <span className="photo-preview" aria-hidden="true">{value.photoUrl && <img src={value.photoUrl} alt="" />}</span>
        <div>
          <label className="photo-pick">
            {value.photoUrl ? "Change photo" : "Add a photo"} <span className="hint">(optional)</span>
            <input type="file" accept="image/*" onChange={pick} />
          </label>
          {value.photoUrl && (
            <button type="button" className="btn-ghost btn-sm" onClick={() => onChange({ ...value, photoUrl: null })}>Remove photo</button>
          )}
          {error && <p className="err" role="alert">{error}</p>}
        </div>
      </div>
      <div className="form-row">
        <label>
          Occupation <span className="hint">(optional)</span>
          <input type="text" value={value.occupation} maxLength={80} placeholder="e.g. Teacher"
            onChange={(e) => onChange({ ...value, occupation: e.target.value })} />
        </label>
        <label>
          {lived ? "Where they lived" : "Lives in"} <span className="hint">(town and country, not a street)</span>
          <input type="text" value={value.residence} maxLength={80} placeholder="e.g. Jinja, Uganda"
            onChange={(e) => onChange({ ...value, residence: e.target.value })} />
        </label>
      </div>
    </>
  );
}
