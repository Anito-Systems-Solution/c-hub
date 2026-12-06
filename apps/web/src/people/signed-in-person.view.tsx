import type { SignedInPerson } from "./api";

/** The header's signed-in Person: their GitHub avatar and login, and a "Sign out" button. */
export function SignedInPersonView({ person, onSignOut }: { person: SignedInPerson; onSignOut: () => void }) {
  return (
    <div className="person">
      <img src={person.avatar_url} alt={person.login} />
      <span>{person.login}</span>
      <button type="button" onClick={onSignOut}>
        Sign out
      </button>
    </div>
  );
}
